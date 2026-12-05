// Market model: what the listings and the sales of cozy.markets really say, as pure functions (no DOM, no network, no database).
// Served at /formulas/market-model.mjs for every app; the hub fits the constants from its own data (/api/market-calibration).
//
// What the data showed (hub data of 3 to 4 December 2026, 627 scans, 13,900 sales):
//  1. Sales happen at the BOTTOM of the ask book: the median sold price is about 0.76 of the median ask (scrolls 0.74), and sits
//     near the cheapest current asks. A price taken from the middle of the asks is not what you will be paid.   -> calibrate()
//  2. You pay the asks, and a big order walks UP the book: 7 scrolls cost more per scroll than 1.                 -> walkBook()
//  3. A listing is not gone after an hour. Within 3 hours 29% of listings first seen under 1 hour old are gone, but only 10 to
//     12% of listings that were already 6 hours or more old. A listing priced far under the rest vanishes about twice as fast.
//                                                                                                                 -> availability()
//  4. How fast an item sells (sales per day) against how many asks are listed says how long a price waits.       -> daysToSell()

/** Quantile of a list (linear between neighbours). null for an empty list. */
export function quantile(values, q) {
  const a = [...values].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

/** The ask book: [{ price, stock }] cheapest first, from listings, optionally only those listed within `windowMin` minutes of `now`. */
export function askBook(listings, { windowMin = null, now = Date.now() } = {}) {
  const rows = listings.filter((l) => l.price > 0 && (!windowMin || (l.listed_at && now - Date.parse(l.listed_at) <= windowMin * 60000)));
  return rows.map((l) => ({ price: l.price, stock: Math.max(1, l.stock || 1) })).sort((a, b) => a.price - b.price);
}

/** What buying `n` units costs when you take the cheapest asks first: { cost, avg, last, got, short }. */
export function walkBook(book, n) {
  let left = Math.max(0, Math.floor(n)), cost = 0, last = null;
  for (const b of book) {
    if (left <= 0) break;
    const take = Math.min(left, b.stock || 1);
    cost += take * b.price; left -= take; last = b.price;
  }
  const got = Math.max(0, Math.floor(n)) - left;
  return { cost, avg: got ? cost / got : null, last, got, short: left };
}

/**
 * Sold against asked. soldPrices: what units really sold for; askPrices: every unit now listed (one entry per unit in stock).
 * factor = what a typical sale pays as a share of the typical ask, pulled toward `prior` when there are few sales (weight = how many
 * sales count as much as the prior). perDay: sales per day over the span the sales cover. clearDays: units listed / sales per day.
 */
export function calibrate({ soldPrices = [], soldTimes = [], askPrices = [] }, { prior = 0.76, priorWeight = 50 } = {}) {
  const n = soldPrices.length;
  const medSold = quantile(soldPrices, 0.5), medAsk = quantile(askPrices, 0.5);
  const raw = medSold != null && medAsk > 0 ? medSold / medAsk : null;
  const factor = raw == null ? prior : (n * raw + priorWeight * prior) / (n + priorWeight);
  const t = soldTimes.map((x) => Date.parse(x)).filter(Number.isFinite);
  const days = t.length > 1 ? Math.max(0.25, (Math.max(...t) - Math.min(...t)) / 864e5) : null;
  const perDay = days ? n / days : null;
  return { n, medSold, medAsk, raw, factor: Math.min(1.25, Math.max(0.1, factor)), perDay, clearDays: perDay ? askPrices.length / perDay : null, p25Sold: quantile(soldPrices, 0.25), p75Sold: quantile(soldPrices, 0.75) };
}

/** Prior factor per category: the median of the items' own factors, weighted by nothing (a prior should not be dominated by one busy item). */
export function categoryPriors(cals) {
  const by = {};
  for (const c of cals) if (c.raw != null && c.n >= 30) (by[c.category] ||= []).push(c.raw);
  const all = Object.values(by).flat();
  const out = { _all: all.length ? quantile(all, 0.5) : 0.76 };
  for (const [k, v] of Object.entries(by)) if (v.length >= 3) out[k] = quantile(v, 0.5);
  return out;
}

/** How many days a unit priced at `price` waits, if buyers take the cheapest asks first at `perDay` units a day. */
export function daysToSell(book, price, perDay) {
  if (!(perDay > 0)) return null;
  const cheaper = book.filter((b) => b.price < price).reduce((a, b) => a + (b.stock || 1), 0);
  return (cheaper + 1) / perDay;
}

/** The price at which a unit waits about `days`: the ask that has `perDay * days` units cheaper than it (never below the cheapest ask). */
export function priceForDays(book, perDay, days) {
  if (!book.length) return null;
  if (!(perDay > 0)) return book[book.length - 1].price;
  let need = Math.max(0, perDay * days - 1);
  for (const b of book) { need -= b.stock || 1; if (need < 0) return b.price; }
  return book[book.length - 1].price;
}

// ---- will the listing still be there? ----
// Share of listings gone between two scans about 2 hours apart (hub data, by how old the listing was and how its price compared with the
// item's median ask). Converted to a hazard per hour. The hub refits these from its own scans (/api/market-calibration).
export const DEFAULT_SURVIVAL = {
  meanGapH: 1.9,
  goneAll: 0.148,
  goneByAge: { "0-1h": 0.289, "1-3h": 0.174, "3-6h": 0.152, "6-12h": 0.105, "12h+": 0.119 },
  goneByDeal: { "<80%": 0.19, "80-120%": 0.077, "120%+": 0.199 },
};
export const ageBucket = (h) => (h < 1 ? "0-1h" : h < 3 ? "1-3h" : h < 6 ? "3-6h" : h < 12 ? "6-12h" : "12h+");
export const dealBucket = (r) => (r < 0.8 ? "<80%" : r <= 1.2 ? "80-120%" : "120%+");
const hazard = (gone, gap) => -Math.log(1 - Math.min(0.99, Math.max(1e-6, gone))) / gap;

/**
 * Chance a listing is still there when you get to it. ageH: hours since it was listed; ratio: its price over the item's median ask;
 * reactionMin: how long you need to get to the shop (default 30 minutes).
 * The hazard (chance of going per hour) is the age effect times the price effect, each measured against the average listing:
 * h = h(age) * h(price) / h(all). A listing priced far under the rest goes faster than its age alone says.
 */
export function availability({ ageH, ratio = 1, reactionMin = 30 }, model = DEFAULT_SURVIVAL) {
  const gap = model.meanGapH || 1.9;
  const hAll = hazard(model.goneAll ?? 0.148, gap);
  const hAge = hazard(model.goneByAge[ageBucket(Math.max(0, ageH))] ?? model.goneAll ?? 0.148, gap);
  const hDeal = hazard(model.goneByDeal[dealBucket(ratio)] ?? model.goneAll ?? 0.148, gap);
  return Math.exp(-((hAge * hDeal) / hAll) * (reactionMin / 60));
}

/** Fit the table from observed pairs: [{ ageH, ratio, gone (0 or 1), gapH }]. Buckets with fewer than `min` rows keep the default. */
export function fitSurvival(rows, { min = 200, base = DEFAULT_SURVIVAL } = {}) {
  const sum = (key, buckets) => {
    const acc = {};
    for (const r of rows) { const k = buckets(r); (acc[k] ||= { n: 0, gone: 0 }); acc[k].n++; acc[k].gone += r.gone; }
    return acc;
  };
  const age = sum("age", (r) => ageBucket(r.ageH)), deal = sum("deal", (r) => dealBucket(r.ratio));
  const out = { meanGapH: rows.length ? rows.reduce((a, r) => a + r.gapH, 0) / rows.length : base.meanGapH, goneAll: rows.length ? rows.reduce((a, r) => a + r.gone, 0) / rows.length : base.goneAll, goneByAge: { ...base.goneByAge }, goneByDeal: { ...base.goneByDeal }, n: rows.length };
  for (const [k, v] of Object.entries(age)) if (v.n >= min) out.goneByAge[k] = v.gone / v.n;
  for (const [k, v] of Object.entries(deal)) if (v.n >= min) out.goneByDeal[k] = v.gone / v.n;
  return out;
}
