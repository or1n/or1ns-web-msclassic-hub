// Walk-forward backtest against "price stays flat". At every origin day a model sees only what was known then; the target is the median price of the days
// around origin + horizon. Pure. A model passes only when its error is at least 3 % lower than flat AND it wins in 90 % of week-block bootstrap samples.
import * as I from "../formulas/inflation.mjs";
import * as A from "../formulas/analogs.mjs";
import { median, quantile } from "./stats.mjs";
import { ewma, kalman, naive } from "./forecast.mjs";

/** The models the hub has ("trend", "analogs") and the simple ones. Each: (ctx) => (id, pts) => price or null. */
export const MODELS = {
  naive: () => (_id, pts) => naive(pts),
  ewma: () => (_id, pts) => ewma(pts),
  kalman: () => (_id, pts) => kalman(pts),
  trend: ({ horizon, index }) => (_id, pts) => {
    const r = pts.length >= 4 ? I.recentStats(pts, index) : null;
    return I.forecastPrice({ price: naive(pts), inflDay: 0, realDay: r?.perDay, realLong: r?.perDayLong, n: r?.n || 0 }, horizon);
  },
  analogs: ({ horizon, index, known }) => {
    const items = new Map([...known].map(([id, pts]) => [id, { pts }]));
    const model = A.trainAnalogs(items, index, new Map(), { horizon, step: horizon > 7 ? 7 : 2 });
    return (id, pts) => {
      const f = A.featuresAt(pts, pts[pts.length - 1].day, index, null, model.mktMedian);
      const a = A.predictAnalog(model, f, { selfId: id });
      return a ? naive(pts) * (1 + a.q50) : null;
    };
  },
};

/** Pinball loss. */
export const pinball = (q, y, f) => Math.max(q * (y - f), (q - 1) * (y - f));

function target(pts, origin, h) {
  const v = pts.filter((p) => p.day > origin && p.day >= origin + h - 1 && p.day <= origin + h + 1).map((p) => p.price);
  return v.length ? median(v) : null;
}
const drift = (known) => {
  const idx = new Map(I.driftIndex(known, { minItems: 8 }).days.map((d) => [d.day, d.index]));
  if (!idx.size) return idx;
  const days = [...idx.keys()].sort((a, b) => a - b);
  let last = 1;
  for (let d = days[0]; d <= days[days.length - 1] + 1; d++) { if (idx.has(d)) last = idx.get(d); else idx.set(d, last); }
  return idx;
};
const mean = (a) => a.reduce((t, v) => t + v, 0) / a.length;

/** A repeatable random number source, so the same data gives the same report. */
const rng = (seed = 1) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

/** Share of week-block resamples in which the model's mean absolute error is below naive's. */
export function winShare(rows, { samples = 500, seed = 7 } = {}) {
  const blocks = new Map();
  for (const r of rows) (blocks.get(Math.floor(r.origin / 7)) || blocks.set(Math.floor(r.origin / 7), []).get(Math.floor(r.origin / 7))).push(Math.abs(r.base) - Math.abs(r.err));
  const b = [...blocks.values()].map((a) => ({ sum: a.reduce((t, v) => t + v, 0), n: a.length })), next = rng(seed);
  if (b.length < 2) return null;
  let wins = 0;
  for (let s = 0; s < samples; s++) { let sum = 0; for (let i = 0; i < b.length; i++) sum += b[Math.floor(next() * b.length)].sum; if (sum > 0) wins++; }
  return wins / samples;
}

/**
 * @param {Map<any, { day: number, price: number }[]>} series daily points per item, sorted by day
 * @returns {{ items: number, first: number, last: number, horizons: Record<string, any> }}
 */
export function backtest(series, { horizons = [1, 7, 30], step = 1, warmup = 7, minPoints = 4, models = MODELS } = {}) {
  let first = Infinity, last = -Infinity;
  for (const pts of series.values()) { first = Math.min(first, pts[0].day); last = Math.max(last, pts[pts.length - 1].day); }
  const out = { items: series.size, first, last, horizons: {} };
  for (const h of horizons) {
    const rows = Object.fromEntries(Object.keys(models).map((m) => [m, []]));
    const origins = [];
    for (let o = first + warmup; o + h <= last; o += step) {
      const known = new Map();
      for (const [id, pts] of series) { const p = pts.filter((x) => x.day <= o); if (p.length >= minPoints && p[p.length - 1].day >= o - 3) known.set(id, p); }
      if (!known.size) continue;
      const cases = [...known].map(([id, pts]) => ({ id, pts, y: target(series.get(id), o, h) })).filter((c) => c.y > 0);
      if (!cases.length) continue;
      origins.push(o);
      const ctx = { horizon: h, index: drift(known), known };
      for (const [name, make] of Object.entries(models)) {
        const f = make(ctx);
        for (const c of cases) {
          const base = Math.log(c.y / naive(c.pts)), got = f(c.id, c.pts);
          rows[name].push({ origin: o, base, err: got > 0 ? Math.log(c.y / got) : base, made: got > 0 });   // no answer = the flat one
        }
      }
    }
    if (!origins.length) { out.horizons[h] = { n: 0, note: "not enough history" }; continue; }
    const naiveMae = mean(rows.naive.map((r) => Math.abs(r.err)));
    const res = { n: rows.naive.length, origins: origins.length, models: {} };
    for (const [name, list] of Object.entries(rows)) {
      // coverage of the 80 % band, using only errors of earlier origins (matured by then)
      let inside = 0, scored = 0;
      for (const o of origins) {
        const past = list.filter((r) => r.origin + h + 1 <= o).map((r) => r.err);
        if (past.length < 30) continue;
        const lo = quantile(past, 0.1), hi = quantile(past, 0.9);
        for (const r of list) if (r.origin === o) { scored++; if (r.err >= lo && r.err <= hi) inside++; }
      }
      const mae = mean(list.map((r) => Math.abs(r.err))), win = name === "naive" ? null : winShare(list);
      const errs = list.map((r) => r.err);
      res.models[name] = {
        mae, mdae: median(errs.map(Math.abs)), relMae: naiveMae ? mae / naiveMae : null, winShare: win,
        pinball50: mean(errs.map((e) => pinball(0.5, e, 0))), coverage80: scored ? inside / scored : null,
        lo: quantile(errs, 0.1), hi: quantile(errs, 0.9), answered: list.filter((r) => r.made).length / list.length,
        pass: name !== "naive" && naiveMae > 0 && mae / naiveMae < 0.97 && win != null && win >= 0.9,
      };
    }
    out.horizons[h] = res;
  }
  return out;
}
