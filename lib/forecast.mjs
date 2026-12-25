// Simple forecast models on a daily price series [{ day, price }] (day = day number), pure. "naive" (price stays flat) is the bar every model must beat:
// lib/backtest.mjs measures that, and only a model that passes the gate there may be shown as a forecast.
import { quantile } from "./stats.mjs";

const lv = (p) => Math.log(p.price);

/** The last known price. */
export const naive = (pts) => pts[pts.length - 1].price;

/** Time-decayed, clipped average of log price (robust fixed smoothing). */
export function ewma(pts, { halfLife = 3, clip = 0.5 } = {}) {
  let m = lv(pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const a = 1 - 2 ** (-(pts[i].day - pts[i - 1].day) / halfLife);
    m += a * Math.max(-clip, Math.min(clip, lv(pts[i]) - m));
  }
  return Math.exp(m);
}

/** Robust local level (Kalman with gaps): Huber weighting, and three same-side surprises in a row are accepted as a real step. */
export function kalman(pts, { q = 0.002, r = 0.02 } = {}) {
  let m = lv(pts[0]), P = r, run = 0;
  for (let i = 1; i < pts.length; i++) {
    P += q * Math.max(1, pts[i].day - pts[i - 1].day);
    const e = lv(pts[i]) - m, u = e / Math.sqrt(P + r);
    run = Math.abs(u) > 2 ? (run * Math.sign(u) >= 0 ? run + Math.sign(u) : Math.sign(u)) : 0;
    if (Math.abs(run) >= 3) { P += e * e; run = 0; }
    const R = Math.abs(u) > 2 ? (r * Math.abs(u)) / 2 : r, K = P / (P + R);
    m += K * e; P *= 1 - K;
  }
  return Math.exp(m);
}

/** 80 % band around a point forecast from past log errors (actual minus forecast); null with fewer than 30. */
export function band(point, errors) {
  if (errors.length < 30) return null;
  return { lo: Math.round(point * Math.exp(quantile(errors, 0.1))), hi: Math.round(point * Math.exp(quantile(errors, 0.9))), n: errors.length };
}
