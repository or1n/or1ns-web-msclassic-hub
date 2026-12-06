// Risk maths for scrolling and merching. Pure functions (no DOM, no network), tested in tests/risk.test.mjs.
// The engine says what a plan is worth on AVERAGE (policyTable). A merchant also needs to know how often it loses, how badly,
// how much to put in, and whether the plan still pays when the prices it was measured on are a bit worse.
//
//   outcomes(table, price)        every way the plan can end: { p, profit, end, s, g }   (profit counts the purchase and every scroll used)
//   riskStats(outs)               ev, sd, pProfit, worst, best, p10, p50, p90, expectedLoss
//   kellyFraction(outs, stake)    the share of your mesos to put in, so your pile grows fastest (use half of it: fraction 0.5)
//   tierOf(stats, opts)           "sure" (no way to lose), "steady" (wins most of the time), "gamble" (pays on average, loses often)
//   robustProfit(values)          the worst of several valuations (6h prices, 24h prices, everything): the number to trust
//   allocate(ways, capital, opts) which listings to buy with the mesos you have, best risk-adjusted first, spread out

/** Every way the plan in a policyTable can end. Slots only go down, so the table is a small tree (at most 2^slots ends). */
export function outcomes(table, price = 0, { maxEnds = 20000 } = {}) {
  const rows = table.rows, out = [];
  let ends = 0;
  const walk = (i, p, spend) => {
    if (p <= 0 || ends > maxEnds) return;
    const r = rows[i];
    if (r.kind === "scroll") {
      const sc = r.scroll, sp = spend + sc.price, d = r.destroy ?? 0;
      walk(r.ok, p * sc.success, sp);
      if (r.bad != null) walk(r.bad, p * (1 - sc.success) * (1 - d), sp);
      if ((1 - sc.success) * d > 0) { out.push({ p: p * (1 - sc.success) * d, profit: -(price + sp), end: "destroyed", s: r.s - 1, g: r.g }); ends++; }
    } else {
      out.push({ p, profit: (r.sellFor ?? 0) - price - spend, end: r.kind, s: r.s, g: r.g }); ends++;
    }
  };
  walk(0, 1, 0);
  return out;
}

/** Numbers that describe a list of outcomes [{ p, profit }]. */
export function riskStats(outs) {
  const list = outs.filter((o) => o.p > 1e-12).sort((a, b) => a.profit - b.profit);
  if (!list.length) return { ev: 0, sd: 0, pProfit: 0, worst: 0, best: 0, p10: 0, p50: 0, p90: 0, expectedLoss: 0, pLoss: 0 };
  const total = list.reduce((a, o) => a + o.p, 0) || 1;
  const ev = list.reduce((a, o) => a + o.p * o.profit, 0) / total;
  const sd = Math.sqrt(Math.max(0, list.reduce((a, o) => a + o.p * (o.profit - ev) ** 2, 0) / total));
  const pAt = (q) => { let c = 0; for (const o of list) { c += o.p / total; if (c >= q - 1e-12) return o.profit; } return list[list.length - 1].profit; };
  const losses = list.filter((o) => o.profit < 0);
  return {
    ev, sd,
    pProfit: list.filter((o) => o.profit > 0).reduce((a, o) => a + o.p, 0) / total,
    pLoss: losses.reduce((a, o) => a + o.p, 0) / total,
    worst: list[0].profit, best: list[list.length - 1].profit,
    p10: pAt(0.1), p50: pAt(0.5), p90: pAt(0.9),
    expectedLoss: losses.reduce((a, o) => a - o.p * o.profit, 0) / total,       // average mesos lost, counting only the losing ends
  };
}

/**
 * Kelly fraction: the share of your bankroll to put at stake (stake = what one try can lose at most) so that the pile
 * grows fastest in the long run. 0 when the plan does not pay on average. Real sizing uses a half of it (fraction 0.5).
 */
export function kellyFraction(outs, stake, { steps = 200 } = {}) {
  if (!(stake > 0)) return 0;
  const list = outs.filter((o) => o.p > 1e-12);
  const growth = (f) => list.reduce((a, o) => { const w = 1 + f * (o.profit / stake); return w <= 0 ? -Infinity : a + o.p * Math.log(w); }, 0);
  let best = 0, bestV = 0;
  for (let i = 1; i <= steps; i++) { const f = i / steps, v = growth(f); if (v > bestV) { bestV = v; best = f; } }
  return best;
}

/** How many copies of a way to try with this bankroll: half-Kelly by default, never more than what you can afford. */
export function kellyUnits(outs, stake, bankroll, { fraction = 0.5, max = Infinity } = {}) {
  if (!(stake > 0) || !(bankroll > 0)) return 0;
  const f = kellyFraction(outs, stake) * fraction;
  return Math.max(0, Math.min(max, Math.floor((f * bankroll) / stake)));
}

/**
 * sure:   no way to lose (the worst end still pays), or it wins at least `sure` of the time.
 * steady: pays on average and wins at least `steady` of the time (a merchant's bread and butter).
 * gamble: pays on average but loses often: a few big wins pay for many losses.
 * skip:   does not pay on average.
 */
export function tierOf(stats, { sure = 0.97, steady = 0.7 } = {}) {
  if (!(stats.ev > 0)) return "skip";
  if (stats.worst >= 0 || stats.pProfit >= sure) return "sure";
  if (stats.pProfit >= steady) return "steady";
  return "gamble";
}

/** The number to trust: the worst valuation of the same way (for example the 6h and the 24h price lists). */
export const robustProfit = (values) => { const v = values.filter(Number.isFinite); return v.length ? Math.min(...v) : null; };

/** Average profit minus `lambda` standard deviations: ranks a certain 100K above a gamble that also averages 100K. */
export const riskAdjusted = (stats, lambda = 0.5) => stats.ev - lambda * stats.sd;

/**
 * Pick listings to buy with the mesos you have. ways: [{ key, invested, stats, stock? }] (stats from riskStats).
 * Best risk-adjusted profit per meso first, never more than `maxShare` of the capital in one way, tiers "skip" never.
 * Returns { picks: [{ way, units, put }], put, ev, sd, pAllProfit } (ends are treated as independent).
 */
export function allocate(ways, capital, { maxShare = 0.4, lambda = 0.5, minTier = ["sure", "steady"] } = {}) {
  const ok = ways.filter((w) => w.invested > 0 && w.stats && minTier.includes(w.tier ?? tierOf(w.stats)));
  ok.sort((a, b) => riskAdjusted(b.stats, lambda) / b.invested - riskAdjusted(a.stats, lambda) / a.invested);
  let left = capital;
  const picks = [];
  for (const w of ok) {
    const room = Math.min(left, capital * maxShare);
    let units = Math.min(w.stock ?? 1, Math.floor(room / w.invested));
    if (units < 1) continue;
    picks.push({ way: w, units, put: units * w.invested });
    left -= units * w.invested;
  }
  const put = picks.reduce((a, p) => a + p.put, 0);
  const ev = picks.reduce((a, p) => a + p.units * p.way.stats.ev, 0);
  const sd = Math.sqrt(picks.reduce((a, p) => a + p.units * p.way.stats.sd ** 2, 0));
  const pAllProfit = picks.reduce((a, p) => a * p.way.stats.pProfit ** p.units, 1);
  return { picks, put, left, ev, sd, pAllProfit };
}
