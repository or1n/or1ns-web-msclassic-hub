import assert from "node:assert/strict";
import { quantile, buildMarket, solveValue, merchRank, buildCost, cheapestAtLeast, startsFromListings, conditionOf } from "./engine.mjs";
const close = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} != ${b}`);

assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
assert.equal(quantile([], 0.5), null);

// A tiny market: 1 slot left. g=4 sells for 50, g=5 with 0 slots sells for 100.
const L = (price, s, g, stock = 1) => ({ price, slots: s, stats: { watk: g }, stock });
const market = buildMarket([L(50, 1, 4), L(100, 0, 5), L(40, 0, 4)], { sellQuantile: 0, minListings: 1 });
assert.equal(market.price(1, 4).value, 50);
assert.equal(market.price(0, 5).conf, "listed");
const strict = buildMarket([L(50, 1, 4), L(60, 1, 4), L(70, 1, 4), L(500, 1, 6)], { sellQuantile: 0 });
assert.equal(strict.price(1, 6).conf, "nearest");   // one listing does not set a price
const lesser = { label: "lesser", success: 1, gain: 1, price: 10 };
// Sell as is = 50; scroll for 10 then sell 100 = 90.
let r = solveValue({ s: 1, g: 4, scrolls: [lesser], market });
close(r.value, 90, "scroll then sell"); assert.equal(r.action, "scroll");
// At a price of 60 the scroll is not worth it.
r = solveValue({ s: 1, g: 4, scrolls: [{ ...lesser, price: 60 }], market });
close(r.value, 50, "keep selling"); assert.equal(r.action, "sell");

// A 10% scroll that fails leaves (0, 4) worth 40: EV = -10 + 0.1*100 + 0.9*40 = 36 < 50, so do not scroll.
r = solveValue({ s: 1, g: 4, scrolls: [{ label: "greater", success: 0.1, gain: 1, price: 10 }], market });
assert.equal(r.action, "sell");

// Ranking: a listing at 30 for the (1, 4) item makes 60 with the scroll plan.
const ranked = merchRank({ listings: [L(30, 1, 4)], scrolls: [lesser], market });
close(ranked[0].profit, 60, "profit"); assert.equal(ranked[0].firstScroll, "lesser");

// Build cost, one slot, 10% scroll, failed item resells for m: W = (C + s - 0.9 m) / 0.1.
const m2 = buildMarket([L(40, 0, 4), L(100, 0, 5), L(60, 1, 4)], { sellQuantile: 0, minListings: 1 });
const C = 60, sPrice = 10, m = 40;
const built = buildCost({ starts: [{ s: 1, g: 4, price: C }], scrolls: [{ label: "greater", success: 0.1, gain: 1, price: sPrice }], market: m2, target: 5 });
close(built.cost, (C + sPrice - 0.9 * m) / 0.1, "retry fixed point");
// With a 100% scroll the cost is just item + scroll.
const sure = buildCost({ starts: [{ s: 1, g: 4, price: C }], scrolls: [lesser], market: m2, target: 5 });
close(sure.cost, 70, "100% route");
// Unreachable target.
assert.equal(buildCost({ starts: [{ s: 0, g: 4, price: C }], scrolls: [lesser], market: m2, target: 9 }), null);

assert.equal(cheapestAtLeast([L(100, 0, 5), L(90, 0, 6)], { target: 5 }).price, 90);
const st0 = startsFromListings([L(50, 1, 4), L(45, 1, 4)])[0]; assert.equal(st0.min, 45); close(st0.price, 46.25, "typical ask");

// Condition vs the clean listings.
const clean = [L(1, 7, 31), L(1, 7, 34), L(1, 7, 37)];
assert.equal(conditionOf(L(1, 7, 31), clean).kind, "below average");
assert.equal(conditionOf(L(1, 7, 37), clean).kind, "above average");
assert.equal(conditionOf(L(1, 7, 34), clean).kind, "average");
assert.equal(conditionOf(L(1, 3, 38), clean).kind, "pre-scrolled");
console.log("scroll-lab engine tests passed");

// Outliers and age
import { cleanListings, withinMinutes } from "./engine.mjs";
const base = [L(1000, 7, 34), L(1100, 7, 34), L(1200, 7, 34), L(1300, 7, 34), L(100, 7, 34), L(9000, 7, 34)];
const cl = cleanListings(base);
assert.deepEqual(cl.removed.map((x) => x.price).sort((a, b) => a - b), [100, 9000]);
assert.equal(cl.kept.length, 4);
const now = Date.now();
const aged = [{ price: 1, listed_at: new Date(now - 10 * 60000).toISOString() }, { price: 2, listed_at: new Date(now - 90 * 60000).toISOString() }, { price: 3 }];
assert.deepEqual(withinMinutes(aged, 59, now).map((x) => x.price), [1]);
assert.equal(withinMinutes(aged, 0, now).length, 3);
console.log("clean/age tests passed");

// Chaos: 10%, destroys the item on failure: value = -price + 0.1 * (sale after success) + 0.9 * 0.
const mc = buildMarket([L(50, 1, 4), L(1000, 0, 8), L(40, 0, 4)], { sellQuantile: 0, minListings: 1 });
const chaos = { label: "chaos", success: 0.1, gain: 4, price: 10, destroyOnFail: 1 };
const rc = solveValue({ s: 1, g: 4, scrolls: [chaos], market: mc });
close(rc.value, -10 + 0.1 * 1000, "chaos EV"); assert.equal(rc.action, "scroll");
console.log("chaos tests passed");

// Listings that show slots but not the stat (Shoes, Hats...) count as the base value, so a scroll route exists.
{
  const { withStat, startsFromListings: sfl, buildCost: bc, buildMarket: bm } = await import("./engine.mjs");
  const raw = Array.from({ length: 5 }, (_, i) => ({ price: 10000 + i, slots: 5, stats: {} }));
  const w = withStat(raw, "jump", 0);
  assert.equal(w.filled, 5);
  assert.equal(withStat([{ price: 1, slots: 5, stats: { jump: 2 } }], "jump", 0).filled, 0);
  const z = withStat([{ price: 1, slots: 5, stats: { dex: 3, slots: 5 } }, { price: 2, slots: 5, stats: {} }], "jump", 0);
  assert.equal(z.rows[0].stats.jump, 0); assert.equal(z.filled, 0); assert.equal(z.rows[1].stats.jump, undefined);   // read listing: absent = 0; unread one: left out
  const scrolls = [{ label: "lesser", success: 1, gain: 1, price: 2500 }, { label: "int", success: 0.6, gain: 2, price: 100000 }];
  const built = bc({ starts: sfl(w.rows, { stat: "jump" }), scrolls, market: bm(w.rows, { stat: "jump", maxSlots: 5 }), target: 4 });
  assert.ok(built && built.policy.filter((p) => p.do === "scroll").length >= 4, "route exists for an unread stat");
}
console.log("unread-stat tests passed");

// The if/else table tells the same story as the solver: expected value, probabilities add up, nothing sells at a guessed price.
{
  const { policyTable: pt, solveValue: sv, strictMarket: sm, buildMarket: bm2 } = await import("./engine.mjs");
  const mk = (price, s, g, n) => Array.from({ length: n }, () => ({ price, slots: s, stats: { watk: g } }));
  const listed = [...mk(100, 2, 0, 3), ...mk(110, 1, 0, 3), ...mk(500, 1, 1, 3), ...mk(90, 0, 0, 3), ...mk(300, 0, 1, 3), ...mk(1000, 0, 2, 3)];
  const mkt = sm(bm2(listed, { stat: "watk", maxSlots: 2 }));
  const scrolls = [{ label: "greater", success: 0.1, gain: 1, price: 5, destroyOnFail: 0 }, { label: "lesser", success: 1, gain: 1, price: 20, destroyOnFail: 0 }];
  const t = pt({ s: 2, g: 0, scrolls, market: mkt, price: 100 });
  const v = sv({ s: 2, g: 0, scrolls, market: mkt });
  assert.ok(Math.abs(t.value + 100 - v.value) < 1e-6, "table value matches solver");
  const sold = t.rows.filter((r) => r.kind === "sell").reduce((a, r) => a + r.p, 0);
  assert.ok(Math.abs(sold + t.destroyed - 1) < 1e-9, "probabilities add up to 1");
  assert.ok(t.rows.every((r) => r.kind !== "sell" || r.listed >= 3), "only listed states are sold");
}
console.log("policy table tests passed");

// price fences: honest spread stays, a godly and a bricked price are cut
{
  const { priceFences, cleanListings } = await import("./engine.mjs");
  const base = [100, 105, 98, 110, 95, 102, 108, 99, 104, 101, 97, 106].map((p) => p * 1000);
  const f = priceFences(base);
  if (!(f.lo < 95000 && f.hi > 110000)) throw new Error("fence should include the honest range: " + JSON.stringify(f));
  if (priceFences([1, 2, 3])) throw new Error("too few prices: no fence");
  const rows = [...base, 900000, 8000].map((price) => ({ price, slots: null, stats: {} }));
  const out = cleanListings(rows, { stat: "watk" });
  if (out.removed.length !== 2 || !/above/.test(out.removed.find((r) => r.price === 900000).reason) || !/below/.test(out.removed.find((r) => r.price === 8000).reason)) throw new Error("outliers not tagged: " + JSON.stringify(out.removed.map((r) => [r.price, r.reason])));
  console.log("price fence tests passed");
}

// every option side by side: the winner is the solver's own choice, and no tier is left out
{
  const { optionTable, makeSolver } = await import("./engine.mjs");
  const mk = { price: (s, g) => ({ value: 100000 + g * 40000 - (7 - s) * 1000 }) };
  const sc = [{ label: "L", tier: "lesser", price: 20000, success: 1, gain: 1, destroyOnFail: 0 }, { label: "I", tier: "intermediate", price: 30000, success: 0.6, gain: 2, destroyOnFail: 0 }, { label: "G", tier: "greater", price: 15000, success: 0.1, gain: 4, destroyOnFail: 0 }, { label: "C", tier: "chaos", price: 40000, success: 0.1, gain: 5, destroyOnFail: 0.5 }];
  const rows = optionTable({ s: 3, g: 0, scrolls: sc, market: mk });
  if (rows.length !== 5) throw new Error("sell + 4 scrolls expected, got " + rows.length);
  const top = makeSolver({ scrolls: sc, market: mk })(3, 0);
  if (Math.abs(rows[0].value - top.value) > 1e-6) throw new Error("the best row must equal the solver value");
  if (rows.filter((r) => r.best).length !== 1 || rows.some((r, i) => i && r.value > rows[i - 1].value)) throw new Error("rows must be sorted, one best");
  const chaos = rows.find((r) => r.scroll?.tier === "chaos"); if (Math.abs(chaos.pBoom - 0.45) > 1e-9) throw new Error("chaos boom chance is 0.9 * 0.5 = 0.45");
  console.log("option table tests passed");
}

// ---- D5: the solver against a simulation and against exhaustive search ----
import { makeSolver, policyTable } from "./engine.mjs";
{
  // a market with partial states priced from real listings (3 each), so a failed or half-scrolled item has a resale value
  const mk = (p, s, g) => [0, 1, 2].map((i) => L(p + i, s, g));
  const mkt = buildMarket([...mk(100, 3, 10), ...mk(80, 2, 10), ...mk(60, 1, 10), ...mk(40, 0, 10), ...mk(210, 2, 11), ...mk(150, 1, 11), ...mk(90, 0, 11), ...mk(330, 1, 12), ...mk(200, 0, 12), ...mk(480, 0, 13)], { sellQuantile: 0.5, minListings: 3 });
  const scrolls = [{ label: "sure", success: 1, gain: 1, price: 30 }, { label: "mid", success: 0.6, gain: 2, price: 25 }, { label: "gamble", success: 0.1, gain: 3, price: 8, destroyOnFail: 0 }, { label: "chaos", success: 0.5, gain: 2, price: 20, destroyOnFail: 0.5 }];
  // resale of a partial item: with no scroll worth using, its value is exactly what that state sells for
  assert.equal(solveValue({ s: 2, g: 10, scrolls: [], market: mkt }).value, mkt.price(2, 10).value);
  assert.equal(solveValue({ s: 0, g: 11, scrolls: scrolls, market: mkt }).action, "sell");
  // exhaustive search: every action at every state, no memo, no shared code with makeSolver
  const brute = (s, g) => {
    let best = mkt.price(s, g).value ?? -Infinity;
    if (s > 0) for (const sc of scrolls) { const d = sc.destroyOnFail ?? 0; const ok = brute(s - 1, g + sc.gain), bad = brute(s - 1, g); const v = -sc.price + sc.success * ok + ((1 - sc.success) * (1 - d) > 0 ? (1 - sc.success) * (1 - d) * bad : 0); if (v > best) best = v; }
    return best;
  };
  for (const [s, g] of [[3, 10], [2, 10], [2, 11], [1, 11], [3, 11]]) close(solveValue({ s, g, scrolls, market: mkt }).value, brute(s, g), `brute force at (${s}, ${g})`);
  // Monte Carlo: play the solver's policy 40000 times; the mean net must be within 4 standard errors of the value it claims
  let seed = 12345; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const rec = makeSolver({ scrolls, market: mkt, unit: 1, destroy: 0 });
  const play = (s0, g0) => {
    let s = s0, g = g0, paid = 0;
    for (let guard = 0; guard < 20; guard++) {
      const st = rec(s, g);
      if (st.action !== "scroll") return (st.sell ?? 0) - paid;
      paid += st.scroll.price;
      if (rnd() < st.scroll.success) { s -= 1; g += st.scroll.gain; }
      else { if (rnd() < (st.scroll.destroyOnFail ?? 0)) return -paid; s -= 1; }
    }
    return -paid;
  };
  for (const [s, g] of [[3, 10], [2, 11]]) {
    const N = 40000; let sum = 0, sq = 0;
    for (let i = 0; i < N; i++) { const x = play(s, g); sum += x; sq += x * x; }
    const mean = sum / N, se = Math.sqrt(Math.max(0, sq / N - mean * mean) / N), claimed = solveValue({ s, g, scrolls, market: mkt }).value;
    assert.ok(Math.abs(mean - claimed) < 4 * se + 1e-9, `Monte Carlo at (${s}, ${g}): simulated ${mean.toFixed(2)} +- ${se.toFixed(2)} vs solver ${claimed.toFixed(2)}`);
    // and the policy table's own average (policyTable) is the same number
    close(policyTable({ s, g, scrolls, market: mkt, unit: 1, destroy: 0, price: 0 }).value, claimed, "policy table agrees with the solver");
  }
  // the solver is never worse than any fixed plan: always the sure scroll, or never scrolling
  const never = mkt.price(3, 10).value;
  assert.ok(solveValue({ s: 3, g: 10, scrolls, market: mkt }).value >= never - 1e-9);
}
console.log("engine D5 solver tests ok");
