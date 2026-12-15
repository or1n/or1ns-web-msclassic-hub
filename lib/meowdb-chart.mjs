// The "Price over time" chart on a meowdb item page is an SVG: grid lines with value labels (130k, 79.5k, 29k), a dated x axis, a line (daily median),
// a band (typical range) and bars (how many prices that day). This turns it back into numbers: [{ day, median, low, high, n }].
// Also reads the notes under it (patches, maintenance, bans, cash shop, events) as dated markers.
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const num = (t) => { const m = String(t).trim().match(/^([\d.,]+)\s*([kKmMbB]?)$/); if (!m) return null; const v = Number(m[1].replace(/,/g, "")); return v * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] || 1); };
const pts = (d) => [...String(d).matchAll(/[ML]\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** year: the year the page was captured in (the axis labels carry only month and day). */
export function parsePriceChart(html, { year = new Date().getUTCFullYear(), capturedAt = null } = {}) {
  const svg = String(html).match(/<svg[^>]*aria-label="Daily median[^"]*"[\s\S]*?<\/svg>/);
  if (!svg) return null;
  const s = svg[0];
  const label = (s.match(/aria-label="([^"]*)"/) || [])[1] || "";
  // y axis: pairs of (pixel, value) from the grid labels
  const yAx = [...s.matchAll(/<text class="fm-pub-axis" x="[\d.]+" y="([\d.]+)">([^<]+)<\/text>/g)].map((m) => [Number(m[1]) - 4, num(m[2])]).filter((x) => x[1] != null);
  if (yAx.length < 2) return null;
  const [y0, v0] = yAx[0], [y1, v1] = yAx[yAx.length - 1];
  const val = (y) => v0 + ((y - y0) / (y1 - y0)) * (v1 - v0);
  // x axis: dated labels
  const xAx = [...s.matchAll(/<text class="fm-pub-axis" x="([\d.]+)" y="\d+"[^>]*text-anchor="[a-z]+">([A-Z][a-z]{2}) (\d{1,2})<\/text>/g)].map((m) => ({ x: Number(m[1]), t: Date.UTC(year, MONTHS[m[2].toLowerCase()], Number(m[3])) }));
  if (xAx.length < 2) return null;
  // a date label later in the year than the capture means the previous year
  if (capturedAt) for (const a of xAx) if (a.t > Date.parse(capturedAt) + 864e5) a.t = Date.UTC(year - 1, new Date(a.t).getUTCMonth(), new Date(a.t).getUTCDate());
  const ta = xAx[0], tb = xAx[xAx.length - 1];
  const dayOf = (x) => new Date(Math.round(ta.t + ((x - ta.x) / (tb.x - ta.x)) * (tb.t - ta.t)) / 864e5 * 864e5).toISOString().slice(0, 10);
  const line = pts((s.match(/<path class="fm-pub-line" d="([^"]+)"/) || [])[1]);
  const band = pts((s.match(/<path class="fm-pub-band" d="([^"]+)"/) || [])[1]);
  const bars = [...s.matchAll(/<rect class="fm-pub-vol" x="([\d.]+)" width="([\d.]+)" y="([\d.]+)" height="([\d.]+)"/g)].map((m) => ({ x: Number(m[1]) + Number(m[2]) / 2, h: Number(m[4]) }));
  const half = band.length / 2, upper = band.slice(0, half), lower = band.slice(half).reverse();      // the band goes out along the top and back along the bottom
  const maxBar = Math.max(1, ...bars.map((b) => b.h));
  const total = Number((String(html).match(/class="fm-pub-read"[\s\S]*?<span>(\d+) prices<\/span>/) || [])[1]) || null;
  /** @type {Array<{ day: string, median: number, low: number | null, high: number | null, bar: number | null, n?: number | null }>} */
  const rows = line.map(([x, y], i) => {
    const hi = upper[i], lo = lower[i], bar = bars.find((b) => Math.abs(b.x - x) < 9);
    return { day: dayOf(x), median: Math.round(val(y)), low: lo ? Math.round(val(lo[1])) : null, high: hi ? Math.round(val(hi[1])) : null, bar: bar ? bar.h / maxBar : null };
  });
  // the bars are drawn relative to the busiest day: scale them to the page's price count when it says how many prices there were
  const sum = rows.reduce((a, r) => a + (r.bar || 0), 0);
  for (const r of rows) r.n = total && sum ? Math.max(1, Math.round(((r.bar || 0) / sum) * total)) : null;
  for (const r of rows) delete r.bar;
  return { label, rows, total };
}

/** The dated notes (patch, maintenance, bans, cash shop, events) under the chart: [{ kind, when, text, url }]. */
export function parseChartNotes(html) {
  const out = [];
  for (const m of String(html).matchAll(/<span class="fm-note-head"><i class="fm-note-mark fm-note-([a-z]+)"[^>]*><\/i>([^<]*)<span class="fm-note-when">([^<]*)<\/span><\/span><a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)) out.push({ kind: m[1], label: m[2].trim(), when: m[3].trim(), url: m[4], text: m[5].trim() });
  return out;
}
