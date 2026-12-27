// Merching view maths (ROADMAP D5): for a listing you could buy, the whole trade in one row (buy, scroll plan, sell at the median state price,
// profit, odds, capital, time to sell), the "price gap" finder (listings far under what their own state sells for), and the self-vs-buy
// rows for a slot's variants. Pure functions: the engine does the pricing, risk.mjs the odds.
import { policyTable, conditionOf, quantile } from "./engine.mjs";
import { outcomes, riskStats, tierOf } from "./risk.mjs";

/**
 * One merching row for a listing. market: a strictMarket; sellQ: the share of the asks a sale waits at (the same quantile as the market);
 * cal: { perDay, clearDays } measured by the hub (or null).
 * Returns { profit, invested (capital: price + scrolls), roi, pProfit, worst, best, tier, sellDays (time to sell), perDay, steps (scroll labels in order of the likeliest path) }.
 */
export function tradeRow({ price, s, g, scrolls, market, destroy = 0, sellQ = 0.25, cal = null, sure = 0.97, steady = 0.7 }) {
  const table = policyTable({ s, g, scrolls, market, unit: 1, destroy, price });
  const stats = riskStats(outcomes(table, price));
  const invested = price + table.spend;
  const sellDays = cal?.clearDays != null ? Math.max(0.05, cal.clearDays * sellQ) : null;   // a price at that share of the asks waits about that share of the book's clear time
  const steps = [];
  let i = 0;
  for (let n = 0; n < 12 && table.rows[i]?.kind === "scroll"; n++) { steps.push(table.rows[i].scroll.label || table.rows[i].scroll.tier); i = table.rows[i].ok; }
  return {
    profit: table.value, invested, roi: invested > 0 ? table.value / invested : null, sale: table.gross, spend: table.spend,
    pProfit: stats.pProfit, worst: stats.worst, best: stats.best, tier: tierOf(stats, { sure, steady }),
    sellDays, perDay: cal?.perDay ?? null, profitPerDay: sellDays ? table.value / (sellDays + 0.1) : null, steps,
  };
}

/**
 * Price gaps: listings priced well under what the same state (slots left, stat) normally lists for. gap = median - price.
 * Needs minListings in the state, so one stray listing never sets the reference. Sorted by the gap in mesos.
 */
export function priceGaps(listings, { stat = "watk", maxSlots = 7, minListings = 3, minGapPct = 0.15, limit = 50, from = listings } = {}) {
  const cells = new Map();
  const sOf = (l) => l.slots ?? l.stats?.slots;
  for (const l of listings) { const g = l.stats?.[stat], s = sOf(l); if (!Number.isFinite(g) || !Number.isFinite(s) || !(l.price > 0)) continue; const k = s + "|" + g; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(l.price); }
  const clean = listings.filter((l) => sOf(l) === maxSlots);
  const out = [];
  for (const l of from) {
    const g = l.stats?.[stat], s = sOf(l), p = cells.get(s + "|" + g);
    if (!p || p.length < minListings) continue;
    const median = quantile(p, 0.5), gap = median - l.price;
    if (!(gap > 0) || gap / median < minGapPct) continue;
    out.push({ price: l.price, s, g, median, gap, gapPct: gap / median, n: p.length, kind: conditionOf(l, clean, { stat, maxSlots }).kind, listed_at: l.listed_at ?? null, shop: l.shop ?? null, channel: l.channel ?? null, room: l.room ?? null, sig: l.sig ?? null });
  }
  return out.sort((a, b) => b.gap - a.gap).slice(0, limit);
}

/** Listings split by condition: how many, the cheapest and the median price of each kind (clean below / at / above average, pre-scrolled). */
export function byCondition(listings, { stat = "watk", maxSlots = 7 } = {}) {
  const sOf = (l) => l.slots ?? l.stats?.slots;
  const clean = listings.filter((l) => sOf(l) === maxSlots);
  const groups = new Map();
  for (const l of listings) { if (!Number.isFinite(l.stats?.[stat]) || !(l.price > 0)) continue; const k = conditionOf(l, clean, { stat, maxSlots }).kind; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l.price); }
  const order = ["below average", "average", "above average", "pre-scrolled", "unknown"];
  return [...groups.entries()].map(([kind, p]) => ({ kind, n: p.length, min: Math.min(...p), median: quantile(p, 0.5) })).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Self vs buy for one route: make it yourself or buy it finished. */
export function selfVsBuy({ makeCost, finished }) {
  if (makeCost == null && finished == null) return { verdict: "unreachable", saving: null };
  if (finished == null) return { verdict: "scroll", saving: null };
  if (makeCost == null) return { verdict: "buy finished", saving: null };
  return makeCost < finished ? { verdict: "scroll", saving: finished - makeCost } : { verdict: "buy finished", saving: makeCost - finished };
}
