// Analog forecast: what happened next to items that looked like this one before. Pure.
//
// Every item's own history is cut into moments (every `step` days). At each moment we note what the item looked like and what its
// real price (inflation taken out) did over the next `horizon` days. To forecast an item now, we take the `k` past moments that
// looked most like it and read their outcomes: the median is the forecast, the 10th and 90th percentiles are the bad and the
// extreme case, and the share that went up is how sure it is. Nothing is capped: past extremes are real and show in the 90th.
//
// What a moment "looks like" (features, each scaled by its spread over all moments so none dominates):
//   r14     real growth a day over the 2 weeks before (Theil-Sen, recentStats)
//   r30     real growth a day over the 30 days before
//   vs      price against its own 30-day level
//   age     log of the days the item has a price
//   liq     log of units sold a day (meowdb candles, else the sales the hub saw)
//   burn    worn / (worn + listed now): copies locked on characters (ClassicRank), a supply sink
//   turn    sold / (sold + listed now): how fast what is listed sells
//   crate   1 when it comes from a Cash Shop crate, its drop-rate percentile inside that crate in `rateP` (0 = rarest)
//   lvl     log price against the median price of the whole market (cheap and dear items move differently)
// burn, turn and liq are what the hub knows now (no history of them yet), so they describe the item, not the moment.
import { recentStats } from "./inflation.mjs";

const FEATS = ["r14", "r30", "vs", "age", "liq", "burn", "turn", "crate", "rateP", "lvl"];
const W = { r14: 2, r30: 1.5, vs: 1.2, age: 0.6, liq: 1, burn: 1, turn: 0.8, crate: 1.2, rateP: 0.8, lvl: 0.6 };   // how much each feature counts in "looks like"

const q = (s, p) => { if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const priceNear = (pts, day, tol = 3) => { let best = null; for (const p of pts) { const d = Math.abs(p.day - day); if (d <= tol && (!best || d < best.d)) best = { d, price: p.price }; } return best?.price ?? null; };

/** Static facts per item id: { liq, burn, turn, crate, rateP }. lvl and the moment features come from the history. */
export function featuresAt(pts, day, idx, stat, mktMedian) {
  const cut = pts.filter((p) => p.day <= day);
  const r = cut.length >= 4 ? recentStats(cut, idx || new Map()) : null;
  if (!r || r.perDay == null) return null;
  const last = cut[cut.length - 1];
  return { r14: r.perDay, r30: r.perDayLong ?? r.perDay, vs: r.vsBase ?? 0, age: Math.log1p(r.ageDays), liq: Math.log1p(stat?.liq ?? 0), burn: stat?.burn ?? 0, turn: stat?.turn ?? 0.5, crate: stat?.crate ? 1 : 0, rateP: stat?.crate ? stat.rateP ?? 0.5 : 0.5, lvl: mktMedian ? Math.log(last.price / mktMedian) : 0 };
}

/**
 * items: Map id -> { pts:[{day, price}] }, idx: Map day -> inflation index, stats: Map id -> static facts.
 * Returns { rows: [{ f, out, id }], scale } to predict from.
 */
export function trainAnalogs(items, idx, stats, { horizon = 30, step = 7, maxRows = 20000 } = {}) {
  const prices = [...items.values()].map((x) => x.pts[x.pts.length - 1]?.price).filter((v) => v > 0).sort((a, b) => a - b);
  const mktMedian = q(prices, 0.5) || 1;
  const ix = (d) => idx?.get(d) ?? null;
  const rows = [];
  for (const [id, x] of items) {
    const pts = x.pts; if (pts.length < 8) continue;
    const first = pts[0].day, last = pts[pts.length - 1].day;
    for (let d = first + 14; d + horizon <= last; d += step) {
      const p0 = priceNear(pts, d), p1 = priceNear(pts, d + horizon); if (!(p0 > 0 && p1 > 0)) continue;
      const i0 = ix(d), i1 = ix(d + horizon);
      const real = i0 && i1 ? (p1 / i1) / (p0 / i0) - 1 : p1 / p0 - 1;
      const f = featuresAt(pts, d, idx, stats.get(id), mktMedian); if (!f) continue;
      rows.push({ id, f, out: real });
    }
  }
  // spread of each feature, so a 1% daily trend and a 0.3 burn share weigh in on the same footing
  const scale = {};
  for (const k of FEATS) { const v = rows.map((r) => r.f[k]).filter(Number.isFinite).sort((a, b) => a - b); const s = (q(v, 0.84) ?? 1) - (q(v, 0.16) ?? 0); scale[k] = s > 1e-9 ? s / 2 : 1; }
  // keep it fast: an even sample when there are too many moments
  const keep = rows.length > maxRows ? rows.filter((_, i) => i % Math.ceil(rows.length / maxRows) === 0) : rows;
  return { rows: keep, scale, mktMedian, horizon, n: rows.length };
}

/** Forecast for features f: the k most alike past moments of OTHER items (an item never forecasts itself from its own past only). */
export function predictAnalog(model, f, { k = 30, selfId = null } = {}) {
  if (!model?.rows?.length || !f) return null;
  const dist = (g) => { let s = 0; for (const key of FEATS) { const a = f[key], b = g[key]; if (!Number.isFinite(a) || !Number.isFinite(b)) continue; const z = (a - b) / model.scale[key]; s += W[key] * z * z; } return s; };
  const near = [];
  for (const r of model.rows) {
    if (selfId != null && r.id === selfId) continue;
    const d = dist(r.f);
    if (near.length < k) { near.push({ d, r }); if (near.length === k) near.sort((a, b) => a.d - b.d); }
    else if (d < near[k - 1].d) { near[k - 1] = { d, r }; near.sort((a, b) => a.d - b.d); }
  }
  if (near.length < 5) return null;
  const outs = near.map((x) => x.r.out).sort((a, b) => a - b);
  const up = near.filter((x) => x.r.out > 0).length / near.length;
  return { q10: q(outs, 0.1), q50: q(outs, 0.5), q90: q(outs, 0.9), up, n: near.length, alike: near.slice(0, 5).map((x) => x.r.id), spread: q(outs, 0.9) - q(outs, 0.1) };
}

/** A real return over `days` as a rate a day, an hour and a minute (compounded). */
export function perTime(ret, days) {
  if (!Number.isFinite(ret) || ret <= -1) return null;
  const d = Math.pow(1 + ret, 1 / days) - 1;
  return { day: d, hour: Math.pow(1 + d, 1 / 24) - 1, minute: Math.pow(1 + d, 1 / 1440) - 1 };
}

/** hold / sell / buy from an analog forecast (after the 3% tax on a sale and inflation): sure when 60%+ of look-alikes agree. */
export function callOf(a, { infl30 = 0, tax = 0.03 } = {}) {
  if (!a) return { call: "unknown", why: "too few look-alikes in the history" };
  const nominal = (1 + a.q50) * (1 + infl30) - 1, net = (1 + nominal) * (1 - tax) - 1;
  if (net > 0.05 && a.up >= 0.6) return { call: "buy", why: `${Math.round(a.up * 100)}% of look-alikes rose; median +${Math.round(nominal * 100)}% in 30 days` };
  if (a.q50 > 0 && a.up >= 0.5) return { call: "hold", why: `median +${Math.round(nominal * 100)}% in 30 days, ${Math.round(a.up * 100)}% rose` };
  if (a.q50 < 0 && a.up <= 0.4) return { call: "sell", why: `${Math.round((1 - a.up) * 100)}% of look-alikes fell; median ${Math.round(nominal * 100)}% in 30 days` };
  return { call: "hold", why: "look-alikes split: no clear move" };
}
