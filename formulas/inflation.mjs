// Price drift ("inflation") and crate-item price timing, from daily price series.
// Pure maths, no I/O: the hub feeds it rows of { item, day, price, n } and the crate runs.
//
// Two separate effects are in every crate item's price:
//   1. availability: while the crate is on sale new copies keep arriving, so the price falls; once it ends supply stops and the price recovers.
//   2. drift (inflation): everything gets pricier (or cheaper) as mesos pile up, whatever the supply.
// Drift is therefore measured only on items whose supply is NOT changing (their crate ended long ago, scrolls, equips), as the
// median day-on-day log-return across a basket (a "chain-linked" index, so items entering and leaving do not bend it).

const DAY = 864e5;
export const dayNum = (s) => Math.floor(Date.parse(String(s).slice(0, 10) + "T00:00:00Z") / DAY);
export const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Trimmed mean of the middle part (drops the extreme tails), steadier than the mean for thin baskets. */
const trimmed = (a, cut = 0.2) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), k = Math.floor(s.length * cut), m = s.slice(k, s.length - k); return m.length ? m.reduce((t, v) => t + v, 0) / m.length : median(s); };

/** Light smoothing so one odd day does not decide the "cheapest day": centred median of 3 over the days that have a price. */
export function smooth(points) {
  return points.map((p, i) => ({ ...p, price: median(points.slice(Math.max(0, i - 1), i + 2).map((q) => q.price)) }));
}

/**
 * Chain-linked daily index of a basket. series: Map<item, [{day:number, price}]> sorted by day, prices > 0.
 * Each day's return is the trimmed mean of log(price_today / price_yesterday) over items that have both days (needing `minItems`).
 * Returns { days: [{ day, index, ret, n }], perDay (average daily rate over the window), perWeek, perMonth }.
 */
export function driftIndex(series, { minItems = 5, cut = 0.2, from = null, to = null } = {}) {
  const byDay = new Map();
  for (const [, pts] of series) {
    const p = [...pts].sort((a, b) => a.day - b.day);
    for (let i = 1; i < p.length; i++) {
      if (p[i].day !== p[i - 1].day + 1) continue;      // only true consecutive days: a gap would smear a multi-day move into one
      if (from != null && p[i].day < from) continue;
      if (to != null && p[i].day > to) continue;
      const r = Math.log(p[i].price / p[i - 1].price);
      if (!Number.isFinite(r) || Math.abs(r) > 1.2) continue;   // a 3x jump in a day is a data error or a one-off, not drift
      (byDay.get(p[i].day) || byDay.set(p[i].day, []).get(p[i].day)).push(r);
    }
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  let level = 0; const out = []; const rets = [];
  for (const d of days) {
    const v = byDay.get(d);
    if (v.length < minItems) continue;
    const ret = trimmed(v, cut); level += ret; rets.push(ret);
    out.push({ day: d, index: Math.exp(level), ret: Math.exp(ret) - 1, n: v.length });
  }
  const mean = rets.length ? rets.reduce((t, v) => t + v, 0) / rets.length : null;
  const med = median(rets);
  const rate = (r) => (r == null ? null : Math.exp(r) - 1);
  // between the mean and the median: robust to a few huge days but still moves when most days lean one way
  const centre = mean == null ? null : (mean + med) / 2;
  return { days: out, perDay: rate(centre), perWeek: centre == null ? null : Math.exp(centre * 7) - 1, perMonth: centre == null ? null : Math.exp(centre * 30) - 1, daysUsed: rets.length };
}

/** Divide a series by the drift index (day -> index), so what is left is the item's own movement. */
export function deflate(points, indexByDay, base = null) {
  const first = base ?? (points.length ? points[0].day : 0);
  const b = indexByDay.get(first) ?? 1;
  return points.map((p) => ({ ...p, real: p.price / ((indexByDay.get(p.day) ?? 1) / b) }));
}

/**
 * Where on the crate's timeline an item hits its cheapest price.
 * pts: [{day, price}] (daily), release: day number the item first came out, ends: day number the crate stopped selling (or null if still running).
 * Returns { low: {day, price}, daysAfterRelease, daysAfterEnd, vsStart, vsNow, recovery, phase }.
 */
export function cheapestDay(pts, release, ends = null, { now = null } = {}) {
  const p = smooth([...pts].filter((q) => q.price > 0).sort((a, b) => a.day - b.day));
  if (p.length < 4) return null;
  let low = p[0];
  for (const q of p) if (q.price < low.price) low = q;
  const last = p[p.length - 1], first = p[0];
  return {
    low: { day: low.day, price: low.price },
    daysAfterRelease: low.day - release,
    daysAfterEnd: ends != null ? low.day - ends : null,
    vsStart: first.price ? low.price / first.price - 1 : null,       // how far under the first price it dropped
    vsNow: low.price ? last.price / low.price - 1 : null,           // how far the price is above the low today
    firstPrice: first.price, lastPrice: last.price, days: p.length,
    phase: ends != null && low.day > ends ? "after the sale" : "during the sale",
  };
}

/**
 * The typical price path of crate items by day since release: for each day offset, the median across items of price / that item's price on day 1
 * (first week average), after removing drift. Gives "on average, by day N, an item costs X% of its opening price".
 */
export function lifeCurve(items, { indexByDay = null, maxDay = 60, minItems = 4 } = {}) {
  const per = new Map();
  for (const it of items) {
    let pts = [...it.pts].sort((a, b) => a.day - b.day);
    if (indexByDay) pts = deflate(pts, indexByDay).map((q) => ({ ...q, price: q.real }));
    const head = pts.filter((q) => q.day - it.release <= 2).map((q) => q.price);
    const base = head.length ? median(head) : null; if (!base) continue;
    for (const q of pts) { const k = q.day - it.release; if (k < 0 || k > maxDay) continue; (per.get(k) || per.set(k, []).get(k)).push(q.price / base); }
  }
  return [...per.entries()].filter(([, v]) => v.length >= minItems).sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ k, ratio: median(v), lo: quantile(v, 0.25), hi: quantile(v, 0.75), n: v.length }));
}
export function quantile(a, q) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); }

/** Does the item beat drift? Real (deflated) return over the window, plus how often it was above the index day by day. */
export function beatsInflation(pts, indexByDay) {
  const p = [...pts].sort((a, b) => a.day - b.day).filter((q) => q.price > 0);
  if (p.length < 5) return null;
  const real = deflate(p, indexByDay);
  const a = real[0].real, b = real[real.length - 1].real;
  const above = real.filter((q) => q.real >= a).length / real.length;
  const days = p[p.length - 1].day - p[0].day || 1;
  const rets = []; for (let i = 1; i < real.length; i++) rets.push(Math.log(real[i].real / real[i - 1].real));
  const m = rets.reduce((t, v) => t + v, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, rets.length - 1));
  return { nominal: p[p.length - 1].price / p[0].price - 1, real: b / a - 1, realPerDay: Math.exp(Math.log(b / a) / days) - 1, share: above, vol: sd, days };
}

/**
 * A way to play each item, from how it moved against drift (net = real return after the sale tax, share = how often it stood above its start in real terms),
 * how jumpy it is (vol, compared with the other items) and how liquid it is (sold a day).
 *   hold   beats drift, calm, and sells easily: park mesos here while you are not playing
 *   grow   beats drift but jumpy or thin: a position to size small, sell into strength
 *   swing  jumpy and liquid: buy dips, sell rises, in and out within days
 *   pace   about keeps up with drift: holding earns nothing extra, only safety
 *   avoid  loses to drift
 */
export function plays(rows, { liquid = 3, tax = 0.03 } = {}) {
  const vols = rows.map((r) => r.vol).filter(Number.isFinite).sort((a, b) => a - b);
  const hiVol = quantile(vols, 2 / 3) ?? Infinity, loVol = quantile(vols, 1 / 3) ?? 0;
  return rows.map((r) => {
    const easy = r.perDay == null ? null : r.perDay >= liquid;
    let play;
    if (r.net > 0.05 && r.share >= 0.6) play = r.vol <= hiVol && easy !== false ? "hold" : "grow";
    else if (r.net > 0 && r.share >= 0.45) play = "pace";
    else if (r.vol >= hiVol && easy) play = "swing";
    else play = "avoid";
    if (play !== "hold" && r.vol >= hiVol && easy && r.net > -0.2) play = play === "grow" ? "grow" : "swing";
    return { ...r, play, calm: r.vol <= loVol, liquid: easy };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Crate lifecycle: price against how far through the sale a crate is, learned from the crates that already ran.
// A crate sells from T0 to Tend; crates bought on the last day can still be opened for GRACE_DAYS more. Progress p = (day - T0) / (Tend - T0),
// so a 7-day and a 14-day crate line up on one axis (p = 1 is the last sale day, p = 1 + 7/length is the end of the grace window).
// ---------------------------------------------------------------------------------------------------------------------------------
export const GRACE_DAYS = 7;
export const progress = (day, start, end) => (day - start) / Math.max(1, end - start);

/**
 * Median price path by progress. items: [{ pts:[{day,price}], start, end }]. Prices are divided by the item's own first-two-days level
 * (and deflated when indexByDay is given), then pooled in bins of width 1/bins. Returns [{ p, ratio, lo, hi, n }] for bins with enough items.
 */
export function phaseCurve(items, { indexByDay = null, bins = 20, maxP = 2.5, minItems = 4, minRuns = 2 } = {}) {
  // per bin and per crate run: the median over that run's items; then the median across runs, so one crate cannot decide a bin by itself
  const per = new Map();
  for (const it of items) {
    let pts = [...it.pts].sort((a, b) => a.day - b.day);
    if (indexByDay) pts = deflate(pts, indexByDay).map((q) => ({ ...q, price: q.real }));
    const head = pts.filter((q) => q.day - it.start <= 2).map((q) => q.price), base = median(head); if (!base) continue;
    const seen = new Set();
    for (const q of pts) {
      const p = progress(q.day, it.start, it.end); if (p < 0 || p > maxP) continue;
      const b = Math.min(Math.floor(p * bins), Math.floor(maxP * bins)), k = it.id + ":" + b; if (seen.has(k)) continue; seen.add(k);
      const m = per.get(b) || per.set(b, new Map()).get(b), run = it.run ?? it.start;
      (m.get(run) || m.set(run, []).get(run)).push(q.price / base);
    }
  }
  const out = [];
  for (const [b, runs] of [...per.entries()].sort((a, c) => a[0] - c[0])) {
    const meds = [...runs.values()].filter((v) => v.length >= minItems).map((v) => median(v));
    if (meds.length < minRuns) continue;
    out.push({ p: (b + 0.5) / bins, ratio: median(meds), lo: Math.min(...meds), hi: Math.max(...meds), n: [...runs.values()].reduce((t, v) => t + v.length, 0), runs: meds.length });
  }
  return out;
}
/** Ratio of the curve at progress p (linear between bins; the nearest bin beyond the ends). */
export function curveAt(curve, p) {
  if (!curve.length) return null;
  if (p <= curve[0].p) return curve[0].ratio; if (p >= curve[curve.length - 1].p) return curve[curve.length - 1].ratio;
  for (let i = 1; i < curve.length; i++) if (p <= curve[i].p) { const a = curve[i - 1], b = curve[i], t = (p - a.p) / (b.p - a.p); return a.ratio + (b.ratio - a.ratio) * t; }
  return null;
}
/**
 * The two moments worth acting on: the cheapest progress while the crate is on sale (up to the grace window's end), and the best selling
 * progress after it (the highest point once supply has stopped). Returns { buy: {p, ratio}, sell: {p, ratio} | null, edge } where edge is the
 * net gain of buying at the low and selling at the peak after the sale tax.
 */
export function timing(curve0, { graceP = 1.5, tax = 0.03 } = {}) {
  // A bucket can rest on fewer crates than its neighbour (3 against 5), so single buckets jump (x1.0 next to x4.7). Taking the highest
  // raw bucket picked those spikes. Each point is first the run-weighted median of the buckets within 0.1 progress of it, and only
  // buckets that most learned crates agree on (60% of the most runs, at least 3) count.
  const maxRuns = Math.max(...curve0.map((c) => c.runs ?? 3)), minRuns = Math.max(3, Math.ceil(maxRuns * 0.6));
  const curve = smoothCurve(curve0.filter((c) => (c.runs ?? 3) >= minRuns || c.p < 1));
  const on = curve.filter((c) => c.p <= graceP);
  if (on.length < 3) return null;
  const buy = on.reduce((m, c) => (c.ratio < m.ratio ? c : m), on[0]);
  const after = curve.filter((c) => c.p > buy.p && c.p >= 1 && c.p <= graceP + 0.5 && (c.runs ?? 3) >= 3);   // only where at least 3 crates agree, and not far past the grace window
  const sell = after.length >= 2 ? after.reduce((m, c) => (c.ratio > m.ratio ? c : m), after[0]) : null;
  return { buy: { p: buy.p, ratio: buy.ratio, lo: buy.lo, hi: buy.hi }, sell: sell && sell.ratio > buy.ratio ? { p: sell.p, ratio: sell.ratio } : null, edge: sell ? (sell.ratio * (1 - tax)) / buy.ratio - 1 : null };
}
/** Each bucket's ratio as the median of the buckets within `w` progress, weighted by how many crates each rests on. */
export function smoothCurve(curve, w = 0.1) {
  return curve.map((c) => {
    const near = curve.filter((x) => Math.abs(x.p - c.p) <= w + 1e-9).flatMap((x) => Array(Math.max(1, x.runs ?? 1)).fill(x.ratio)).sort((a, b) => a - b);
    const m = near.length % 2 ? near[(near.length - 1) / 2] : (near[near.length / 2 - 1] + near[near.length / 2]) / 2;
    return { ...c, raw: c.ratio, ratio: m };
  });
}
export const rateTier = (rate) => (rate == null ? "all" : rate <= 0.0101 ? "rare" : rate <= 0.0201 ? "mid" : "common");

/**
 * Forecast for a crate run that is on sale or in its grace window, from the learned curve.
 * run: { crate, start, end } (day numbers); items: [{ name, price (now), rate }]; models: { tier: curve | all: curve }; today: day number.
 * Per item: the date and price of the expected low and of the expected peak, scaled from today's price along the curve.
 */
export function forecastRun(run, items, models, today, { tax = 0.03, drift = 0 } = {}) {
  const len = Math.max(1, run.end - run.start), pNow = progress(today, run.start, run.end);
  const status = today < run.start ? "upcoming" : pNow <= 1 + 1 / len ? "on sale" : today <= run.end + GRACE_DAYS ? "grace window" : "over";
  const dateOf = (p) => run.start + Math.round(p * len);
  const out = items.map((it) => {
    const curve = models[rateTier(it.rate)] || models.all; if (!curve?.length || !(it.price > 0)) return null;
    const t = timing(curve, { graceP: 1 + GRACE_DAYS / len, tax }); if (!t) return null;
    const sc = smoothCurve(curve);   // the same smoothed curve the timing reads, so today and the peak are measured alike
    const now = curveAt(sc, Math.max(0, pNow)); if (!now) return null;
    // the low is a date on the crate's own timeline: ahead of today, or already behind it
    const passed = pNow > t.buy.p + 0.02, lowAt = curveAt(sc, t.buy.p);
    // each item moves along the curve with its own strength: amp = how far it already moved against how far the curve moved (1 = like the
    // typical item), from its own prices in this run; an item with few prices is pulled back toward 1
    const amp = Number.isFinite(it.amp) ? it.amp : 1;
    const expLow = passed ? null : it.price * Math.pow(lowAt / now, amp), expPeak = t.sell ? it.price * Math.pow(t.sell.ratio / now, amp) : null;
    const buyAt = expLow ?? it.price, gain = expPeak ? expPeak * (1 - tax) - buyAt : null;
    // how sure: an item that sells often follows the market; one that barely sells may not find a buyer at the peak
    const sure = Number.isFinite(it.perDay) ? it.perDay / (it.perDay + 1) : null;
    return { name: it.name, rate: it.rate, price: it.price, amp: +amp.toFixed(2), perDay: it.perDay ?? null, sure, buyOn: dateOf(t.buy.p), passed, expectedLow: expLow, lowVsNow: expLow == null ? null : expLow / it.price - 1, sellOn: t.sell ? dateOf(t.sell.p) : null, expectedPeak: expPeak, edge: expPeak ? (expPeak * (1 - tax)) / buyAt - 1 : null, gain, buyNow: !passed && pNow >= t.buy.p - 0.05 };
  }).filter(Boolean);
  return { status, progress: pNow, lengthDays: len, graceEnds: run.end + GRACE_DAYS, items: out };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// What to do with an item NOW. Since-launch returns say little: an item that rose 1200% over two months while all prices rose has little left to give
// per day. So the call is made on the RECENT real growth rate (inflation taken out), the item's age, how cheap it is against its own recent level, and
// how easily it sells.
// ---------------------------------------------------------------------------------------------------------------------------------
/** Recent real growth per day (log-linear fit over the last `win` days of deflated prices) and the price against its recent median. */
export function recentStats(pts, indexByDay, { win = 14, base = 30 } = {}) {
  const p = [...pts].filter((q) => q.price > 0).sort((a, b) => a.day - b.day);
  if (p.length < 4) return null;
  const real = deflate(p, indexByDay), last = real[real.length - 1];
  // Theil-Sen: the median of every pairwise slope of ln(real price) against the day, so a few odd sales cannot decide the trend; needs 5+ prices over 6+ days
  const fit = (arr) => { if (arr.length < 5 || arr[arr.length - 1].day - arr[0].day < 6) return null; const sl = []; for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[j].day > arr[i].day) sl.push((Math.log(arr[j].real) - Math.log(arr[i].real)) / (arr[j].day - arr[i].day)); return sl.length ? median(sl) : null; };
  const w = real.filter((q) => q.day >= last.day - win), b = real.filter((q) => q.day >= last.day - base);
  const slope = fit(w), slopeLong = fit(b);
  const medBase = median(b.map((q) => q.real));
  return { slope, slopeLong, perDay: slope == null ? null : Math.exp(slope) - 1, perDayLong: slopeLong == null ? null : Math.exp(slopeLong) - 1, vsBase: medBase ? last.real / medBase - 1 : null, ageDays: last.day - p[0].day, lastDay: last.day, n: w.length };
}
/**
 * One call per item, on recent behaviour:
 *   rising   real growth over the last 2 weeks is clearly positive (>= 1% a day) and the item is not mature
 *   value    priced 15%+ under its own 30-day level, still sells, and not falling hard
 *   steady   keeps pace with inflation, calm: parking spot
 *   mature   old and already far up: little left per day, a slow hold at best
 *   falling  real price dropping (<= -1% a day): do not buy, sell if held
 *   thin     too little data or too few sales to call
 */
export function playsNow(rows, { liquid = 2, matureDays = 45, matureUp = 3 } = {}) {
  return rows.map((r) => {
    const sold = r.perDay ?? null, easy = sold == null ? null : sold >= liquid;
    let play = "thin", why = "";
    const g = r.recent?.perDay, vs = r.recent?.vsBase, age = r.recent?.ageDays ?? 0;
    if (g == null) { play = "thin"; why = "less than 3 prices in the last 2 weeks"; }
    else if (g <= -0.01) { play = "falling"; why = "real price down " + (g * 100).toFixed(1) + "% a day"; }
    else if (age > matureDays && (r.nominal ?? 0) > matureUp && g < 0.01) { play = "mature"; why = "up " + Math.round((r.nominal ?? 0) * 100) + "% since its first price but only " + (g * 100).toFixed(1) + "% a day now"; }
    else if (g >= 0.01 && easy !== false) { play = "rising"; why = "real growth " + (g * 100).toFixed(1) + "% a day over 2 weeks"; }
    else if (vs != null && vs <= -0.15 && easy) { play = "value"; why = Math.round(-vs * 100) + "% under its 30-day level"; }
    else if (Math.abs(g) < 0.01 && easy !== false) { play = "steady"; why = "moves with inflation"; }
    else { play = "thin"; why = easy === false ? "sells under " + liquid + " a day" : "no clear direction"; }
    const score = g == null ? null : g * Math.min(1, (sold ?? 3) / 10 + 0.3);
    return { ...r, play, why, score };
  });
}

/** How strongly one item follows the crate curve so far: log of its own move since the run opened over the curve's move (clamped 0.5..1.5),
 * pulled toward 1 when it has few prices (weight n / (n + 3)). pts: [{ day, price }]. */
export function itemAmp(pts, run, curve, today) {
  const len = Math.max(1, run.end - run.start), pNow = progress(today, run.start, run.end);
  const inRun = pts.filter((x) => x.day >= run.start && x.day <= today && x.price > 0);
  if (inRun.length < 2) return 1;
  const c0 = curveAt(curve, 0), cN = curveAt(curve, Math.max(0, pNow)); if (!c0 || !cN) return 1;
  const itemR = inRun[inRun.length - 1].price / inRun[0].price, curveR = cN / c0;
  if (Math.abs(Math.log(curveR)) < 0.02 || Math.abs(Math.log(itemR)) < 0.005) return 1;
  const raw = Math.max(0.5, Math.min(1.5, Math.log(itemR) / Math.log(curveR)));
  const w = inRun.length / (inRun.length + 3);
  return 1 + w * (raw - 1);
}

/** Price expected in `days`: inflation plus the item's own real growth, the recent rate blended with the 30-day one, kept inside the market's own range (clamp: e.g. the
 * 5th..95th percentile of every item's rate), shrunk toward 0 when it rests on few prices (n / (n + 10)) and fading with a 7-day half-life (a trend does not run forever). */
export function forecastPrice({ price, inflDay = 0, realDay = null, realLong = null, n = 0, clamp = null }, days) {
  if (!(price > 0)) return null;
  const parts = [realDay, realLong].filter(Number.isFinite), g0 = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  const gc = clamp ? Math.max(clamp[0], Math.min(clamp[1], g0)) : g0, g = gc * (n / (n + 10)), h = 7 / Math.LN2;
  const realGrowth = g * h * (1 - Math.exp(-days / h));        // the sum of a daily rate that fades away
  return price * Math.pow(1 + inflDay, days) * Math.exp(realGrowth);
}
