// Scroll maths: listings (cheapest finished item, starts, conditions, fences and filters) (split from engine.mjs).
import { buildMarket, quantile } from "./engine.mjs";

/** Cheapest listing already at or above the target (buying it finished). */
export function cheapestAtLeast(listings, { stat = "watk", target }) {
  let best = null;
  for (const l of listings) {
    const g = l.stats?.[stat];
    if (Number.isFinite(g) && g >= target && l.price > 0 && (!best || l.price < best.price)) best = l;
  }
  return best;
}

/**
 * Starting points from listings, one per (slots, stat) cell: price = a typical ask (quantile, used when you must buy again and again),
 * min = the cheapest ask (what you pay for the first one). Using the cheapest ask for every restart would assume endless lowball listings.
 */
export function startsFromListings(listings, { stat = "watk", quantileAsk = 0.25 } = {}) {
  const cells = new Map();
  for (const l of listings) {
    const g = l.stats?.[stat], s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s) || !(l.price > 0)) continue;
    const k = `${s}|${g}`;
    if (!cells.has(k)) cells.set(k, { s, g, prices: [] });
    cells.get(k).prices.push(l.price);
  }
  return [...cells.values()].map((c) => ({ s: c.s, g: c.g, price: quantile(c.prices, quantileAsk), min: Math.min(...c.prices), n: c.prices.length }));
}

/** How a listing compares with the typical clean one: below / average / above, by percentile of clean listings' stat. */
export function conditionOf(listing, clean, { stat = "watk", maxSlots = 7 } = {}) {
  const g = listing.stats?.[stat], s = listing.slots ?? listing.stats?.slots;
  const vals = clean.map((c) => c.stats?.[stat]).filter(Number.isFinite).sort((a, b) => a - b);
  if (!Number.isFinite(g) || !Number.isFinite(s) || !vals.length) return { kind: "unknown" };
  const used = maxSlots - s;
  if (used > 0) return { kind: "pre-scrolled", used };
  const med = quantile(vals, 0.5), lo = quantile(vals, 0.33), hi = quantile(vals, 0.67);
  return { kind: g < lo ? "below average" : g > hi ? "above average" : "average", used: 0, median: med };
}

/**
 * Drop listings that cannot be real prices: far below or above what the same state normally sells for
 * (mistakes, lowball bait, listings already gone). Reference = the median of listings in the same state (interpolated
 * from neighbouring states when it has fewer than minListings). Returns { kept, removed }.
 */
/**
 * Price fences for listings whose stats are not known (slots or the stat missing): in log price, the Tukey IQR fences (Q1 - k*IQR, Q3 + k*IQR)
 * and a +-z sigma band around the median (the robust sigma is 1.4826 * MAD); a price must be outside BOTH to be called an outlier, so a spread-out
 * but honest market is not cut. Returns { lo, hi } in meso, or null when there are fewer than `min` prices.
 */
export function priceFences(prices, { k = 1.5, z = 2, min = 8 } = {}) {
  const p = prices.filter((x) => x > 0).map(Math.log).sort((a, b) => a - b);
  if (p.length < min) return null;
  const q = (f) => { const i = (p.length - 1) * f, lo = Math.floor(i), hi = Math.ceil(i); return p[lo] + (p[hi] - p[lo]) * (i - lo); };
  const q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1, med = q(0.5);
  const mad = [...p].map((x) => Math.abs(x - med)).sort((a, b) => a - b)[Math.floor(p.length / 2)], sig = 1.4826 * mad;
  const lo = Math.max(q1 - k * iqr, med - z * sig), hi = Math.min(q3 + k * iqr, med + z * sig);   // outside both = outlier
  return { lo: Math.exp(Math.min(lo, med)), hi: Math.exp(Math.max(hi, med)) };
}

export function cleanListings(listings, { stat = "watk", low = 0.3, high = 3, minListings = 3 } = {}) {
  const ref = buildMarket(listings, { stat, sellQuantile: 0.5, minListings });
  const kept = [], removed = [];
  // listings with no usable stats cannot be placed in a state, so their prices are judged against each other (IQR and sigma fences):
  // a price outside the fences is only stated as an outlier: the reason (scrolled, bricked, a mistake) is not known, so none is assumed.
  const unknown = listings.filter((l) => !Number.isFinite(l.stats?.[stat]) || !Number.isFinite(l.slots ?? l.stats?.slots));
  const fence = priceFences(unknown.map((l) => l.price));
  for (const l of listings) {
    const g = l.stats?.[stat], s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s)) {
      if (fence && l.price > fence.hi) removed.push({ ...l, reason: "outlier: priced far above the other listings (stats unknown)", usual: fence.hi });
      else if (fence && l.price < fence.lo) removed.push({ ...l, reason: "outlier: priced far below the other listings (stats unknown)", usual: fence.lo });
      else kept.push(l);
      continue;
    }
    const r = ref.price(s, g).value;
    if (r != null && r > 0 && (l.price < r * low || l.price > r * high)) removed.push({ ...l, reason: l.price < r * low ? "far below usual" : "far above usual", usual: r });
    else kept.push(l);
  }
  return { kept, removed };
}

/** Keep listings posted within the last `minutes` minutes (0 or null = no limit). Listings with no time are dropped when a limit is set. */
export function withinMinutes(listings, minutes, now = Date.now()) {
  if (!minutes) return listings;
  return listings.filter((l) => l.listed_at && now - Date.parse(l.listed_at) <= minutes * 60000);
}

/**
 * The site lists only the stats an item has (a zero is left out). So: a listing whose other stats were read but not this one has
 * it at 0. When NO listing of the item had any stat read, every listing with known slots counts as `base` instead (an assumption:
 * `filled` counts them, 0 otherwise). Returns { rows, filled }.
 */
export function withStat(all, stat, base) {
  const read = (l) => Object.keys(l.stats || {}).some((k) => k !== "slots");
  const anyRead = all.some(read);
  let filled = 0;
  const rows = all.map((l) => {
    if (Number.isFinite(l.stats?.[stat])) return l;
    const sl = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(sl)) return l;
    if (read(l)) return { ...l, stats: { ...l.stats, slots: sl, [stat]: 0 } };     // shown stats, this one absent: it is 0
    if (anyRead) return l;                                                        // other listings were read, this one was not: unknown, left out
    filled++;
    return { ...l, stats: { ...l.stats, slots: sl, [stat]: base }, assumed: true };
  });
  return { rows, filled };
}
