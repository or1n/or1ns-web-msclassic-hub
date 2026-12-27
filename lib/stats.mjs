// The hub's one statistics module (pure). formulas/ keeps its own copies; everything in lib/ and the routes uses these.
import { MARKET_TAX } from "../../../../shared/js/market-tax.mjs";
/** Sale tax share of a completed sale. */
export const TAX = MARKET_TAX;
/** How long a reading stays "fresh", in hours. */
export const WINDOWS = { merchH: 1, buyH: 6, dayH: 24, soldH: 72 };

const sorted = (a) => a.filter((n) => Number.isFinite(n)).sort((x, y) => x - y);
/** Linear-interpolation quantile, null for an empty list. */
export function quantile(a, q) {
  const s = sorted(a);
  if (!s.length) return null;
  const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}
export const median = (a) => quantile(a, 0.5);
/** Median absolute deviation. */
export function mad(a) {
  const m = median(a);
  return m == null ? null : median(a.map((v) => Math.abs(v - m)));
}
/** Modified z-score of a price against baseline prices, on logs (NIST 1.3.5.17; the 0.05 floor keeps a flat history from flagging pennies). */
export function logZ(price, baseline) {
  const x = baseline.filter((v) => v > 0).map(Math.log);
  if (!x.length || !(price > 0)) return 0;
  return 0.6745 * (Math.log(price) - median(x)) / Math.max(mad(x), 0.05);
}
