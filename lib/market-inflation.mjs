// Builds the inflation / timing report from the hub database: drift per basket, when crate items hit their low, and which items beat drift.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import * as I from "../formulas/inflation.mjs";

const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pack = (dr) => ({ perDay: dr.perDay, perWeek: dr.perWeek, perMonth: dr.perMonth, daysUsed: dr.daysUsed, days: dr.days.map((x) => ({ t: I.dayStr(x.day), index: +x.index.toFixed(4), n: x.n })) });

export function buildInflation(db, DATA) {
  const rows = db.prepare("SELECT p.item_id id, i.name, i.site_category cat, i.site_sub sub, p.day, p.median m FROM daily_prices p JOIN items i ON i.id = p.item_id WHERE p.source = 'meowdb' AND p.median > 0").all();
  if (!rows.length) return { error: "no price history yet" };
  const sold = new Map();   // item -> units sold per day (meowdb 'sold' candles carry the day's count)
  for (const r of db.prepare("SELECT item_id id, AVG(n) a, COUNT(*) d FROM daily_prices WHERE source = 'meowdb-sold' AND n > 0 GROUP BY item_id").all()) sold.set(r.id, r.a);
  const items = new Map();
  for (const r of rows) (items.get(r.id) || items.set(r.id, { id: r.id, name: r.name, cat: r.cat, sub: r.sub, pts: [] }).get(r.id)).pts.push({ day: I.dayNum(r.day), price: r.m });
  const lastDay = Math.max(...rows.map((r) => I.dayNum(r.day)));

  // crate membership
  let idx = null; const f = join(DATA, "reference", "crate-index.json");
  if (existsSync(f)) try { idx = JSON.parse(readFileSync(f, "utf8")); } catch { /* none */ }
  const byName = new Map([...items.values()].map((x) => [x.name.toLowerCase(), x]));
  const crateOf = new Map(), runs = [];
  for (const c of idx?.crates || []) {
    const start = I.dayNum(c.start), end = c.end ? I.dayNum(c.end) : null;
    const run = { crate: c.crate, period: c.period ?? null, start, end, ends: end, members: [] };
    for (const it of c.items) { const x = byName.get(String(it.name).toLowerCase()) || byName.get((it.name === "White Bandage" ? "White Bandage (Alt)" : "").toLowerCase()); if (x) { run.members.push({ item: x, rate: it.rate }); if (!crateOf.has(x.id) || crateOf.get(x.id).start > start) crateOf.set(x.id, run); } }
    runs.push(run);
  }

  // baskets
  const settled = new Map(), market = new Map();
  for (const x of items.values()) {
    const run = crateOf.get(x.id);
    if (run) { if (run.end != null && run.end + 7 <= lastDay) settled.set(x.id, x.pts.filter((p) => p.day > run.end + 7)); }
    else if (x.pts.length >= 10) market.set(x.id, x.pts);
  }
  // scroll prices from sales: one median a day per scroll (a scroll is the same every time, so a sale price is a clean price)
  const scrollSales = new Map();
  for (const r of db.prepare("SELECT s.item_id id, substr(s.sold_at,1,10) d, s.price p FROM sales s JOIN items i ON i.id = s.item_id WHERE i.site_category = 'Scroll'").all()) {
    const k = r.id; const m = scrollSales.get(k) || scrollSales.set(k, new Map()).get(k);
    (m.get(r.d) || m.set(r.d, []).get(r.d)).push(r.p);
  }
  const scrolls = new Map();
  for (const [id, m] of scrollSales) { const pts = [...m.entries()].filter(([, a]) => a.length >= 3).map(([d, a]) => ({ day: I.dayNum(d), price: med(a) })).sort((a, b) => a.day - b.day); if (pts.length >= 6) scrolls.set(id, pts); }

  const bs = { cratesSettled: I.driftIndex(settled, { minItems: 5 }), market: I.driftIndex(market, { minItems: 5 }), scrollSales: I.driftIndex(scrolls, { minItems: 4 }) };
  const sizes = { cratesSettled: settled.size, market: market.size, scrollSales: scrolls.size };
  // best estimate: items with a steady supply say the most about drift. A crate item's price after its sale also carries the recovery from supply stopping.
  let best = null;
  if (bs.market.daysUsed >= 14 && sizes.market >= 20) best = { basket: "market", why: "items that are not in a crate (steady supply)" };
  else if (bs.scrollSales.daysUsed >= 10 && sizes.scrollSales >= 8) best = { basket: "scrollSales", why: "scroll sale prices (a scroll is the same every time)" };
  else best = { basket: "cratesSettled", why: "crate items after their sale ended: includes the price recovery once supply stopped, so it overstates true drift. Capture more of the market for a clean figure.", contaminated: true };
  const pick = bs[best.basket];
  best = { ...best, perDay: pick.perDay, perWeek: pick.perWeek, perMonth: pick.perMonth, daysUsed: pick.daysUsed, items: sizes[best.basket] };
  best.days = pack(pick).days;
  best.confidence = best.contaminated ? "low" : pick.daysUsed >= 30 && sizes[best.basket] >= 40 ? "high" : "medium";
  const idxBy = new Map(pick.days.map((x) => [x.day, x.index]));
  // index map needs day numbers; pack() converts later, keep the number map here
  const useIdx = new Map(I.driftIndex(best.basket === "market" ? market : best.basket === "scrollSales" ? scrolls : settled, { minItems: best.basket === "scrollSales" ? 4 : 5 }).days.map((x) => [x.day, x.index]));
  // fill days without an index value by carrying the last known level, so deflating never skips a day
  const days = [...useIdx.keys()].sort((a, b) => a - b); const carry = new Map(); if (days.length) { let last = useIdx.get(days[0]); for (let d = days[0]; d <= lastDay; d++) { if (useIdx.has(d)) last = useIdx.get(d); carry.set(d, last); } }

  // crate timing
  const crates = runs.map((r) => {
    const rec = r.members.map((m) => ({ m, c: I.cheapestDay(m.item.pts, r.start, r.end) })).filter((x) => x.c);
    if (!rec.length) return null;
    const life = I.lifeCurve(r.members.map((m) => ({ pts: m.item.pts, release: r.start })), { indexByDay: carry.size ? carry : null, maxDay: 45, minItems: 4 });
    const per = (fn) => med(rec.map(fn).filter((v) => v != null));
    return { crate: r.crate, period: r.period, start: I.dayStr(r.start), end: r.end != null ? I.dayStr(r.end) : null, items: rec.length,
      lowDay: per((x) => x.c.daysAfterRelease), lowVsStart: per((x) => x.c.vsStart), nowVsLow: per((x) => x.c.vsNow),
      lowAfterSale: rec.filter((x) => x.c.phase === "after the sale").length, life: life.map((x) => ({ k: x.k, ratio: +x.ratio.toFixed(3), lo: +x.lo.toFixed(3), hi: +x.hi.toFixed(3), n: x.n })) };
  }).filter(Boolean);
  // all runs together, the rule of thumb: when to buy
  const allLife = I.lifeCurve(runs.flatMap((r) => r.members.map((m) => ({ pts: m.item.pts, release: r.start }))), { indexByDay: carry.size ? carry : null, maxDay: 60, minItems: 6 });
  let cheapK = null; for (const x of allLife) if (!cheapK || x.ratio < cheapK.ratio) cheapK = x;

  // items: do they beat drift, and how liquid are they
  const out = [];
  for (const x of items.values()) {
    const run = crateOf.get(x.id);
    const b = I.beatsInflation(x.pts, carry);
    if (!b) continue;
    const last = x.pts[x.pts.length - 1], perDay = sold.get(x.id) ?? null;
    const net = (1 - 0.03) * (1 + b.real) - 1;      // keep after the 3% tax on the sale, drift already taken out
    const verdict = net > 0.05 && b.share >= 0.6 ? "beats" : net > 0 && b.share >= 0.45 ? "keeps pace" : "loses";
    out.push({ id: x.id, name: x.name, group: run ? "Crate: " + run.crate : x.sub || x.cat || "Other", price: last.price, nominal: b.nominal, real: b.real, share: b.share, vol: b.vol, days: b.days, net, perDay, verdict });
  }
  const played = I.plays(out);
  return { updated: new Date().toISOString(), lastDay: I.dayStr(lastDay), tax: 0.03, best, baskets: Object.fromEntries(Object.entries(bs).map(([k, v]) => [k, { ...pack(v), items: sizes[k] }])), crates, buyWindow: cheapK ? { day: cheapK.k, ratio: cheapK.ratio, items: cheapK.n } : null, life: allLife.map((x) => ({ k: x.k, ratio: +x.ratio.toFixed(3), lo: +x.lo.toFixed(3), hi: +x.hi.toFixed(3), n: x.n })), items: played.sort((a, b) => b.net - a.net) };
}
