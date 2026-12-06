import assert from "node:assert/strict";
import { buildMarket, policyTable } from "./engine.mjs";
import { outcomes, riskStats, kellyFraction, kellyUnits, tierOf, robustProfit, riskAdjusted, allocate } from "./risk.mjs";
const close = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} != ${b}`);

// Market: (1 slot, g4) sells 50, (0, g5) sells 100, (0, g4) sells 40.
const L = (price, s, g) => ({ price, slots: s, stats: { watk: g }, stock: 1 });
const market = buildMarket([L(50, 1, 4), L(100, 0, 5), L(40, 0, 4)], { sellQuantile: 0, minListings: 1 });

// A 50% scroll (price 10, +1): buy at 30. Pass: sell 100, fail: sell 40.
const half = { label: "half", success: 0.5, gain: 1, price: 10 };
const table = policyTable({ s: 1, g: 4, scrolls: [half], market, price: 30 });
const outs = outcomes(table, 30);
assert.equal(outs.length, 2);
const win = outs.find((o) => o.profit > 0), lose = outs.find((o) => o.profit < 0 || o.profit === 0 || o.profit < win.profit);
close(win.profit, 100 - 30 - 10, "win profit");
close(lose.profit, 40 - 30 - 10, "fail profit");
const st = riskStats(outs);
close(st.ev, table.value, "expected profit equals the table's value");
close(st.pProfit, 0.5, "half the time it wins");
close(st.worst, 0, "worst is break even here");
close(st.best, 60, "best");
close(st.sd, 30, "sd of 0 and 60 at 50/50");

// A plan that can destroy the item: 10% chance of losing everything
const chaos = { label: "chaos", success: 0.5, gain: 1, price: 10, destroyOnFail: 1 };
const rich = buildMarket([L(50, 1, 4), L(200, 0, 5), L(40, 0, 4)], { sellQuantile: 0, minListings: 1 });
const t2 = policyTable({ s: 1, g: 4, scrolls: [chaos], market: rich, price: 20 });
const o2 = outcomes(t2, 20);
close(o2.reduce((a, o) => a + o.p, 0), 1, "probabilities add up to 1");
assert.ok(o2.some((o) => o.end === "destroyed"));
close(riskStats(o2).worst, -(20 + 10), "destroyed: price plus the scroll");

// Sure: selling the item as it is for more than it costs has no loss
const flip = [{ p: 1, profit: 25 }];
assert.equal(tierOf(riskStats(flip)), "sure");
assert.equal(tierOf(riskStats([{ p: 0.8, profit: 20 }, { p: 0.2, profit: -10 }])), "steady");
assert.equal(tierOf(riskStats([{ p: 0.3, profit: 100 }, { p: 0.7, profit: -10 }])), "gamble");
assert.equal(tierOf(riskStats([{ p: 0.5, profit: 10 }, { p: 0.5, profit: -20 }])), "skip");

// Kelly: no edge = 0; a sure win takes everything; a coin flip paying 2:1 gets 25%
assert.equal(kellyFraction([{ p: 0.5, profit: -10 }, { p: 0.5, profit: 10 }], 10), 0);
close(kellyFraction([{ p: 1, profit: 5 }], 10), 1, "a sure win");
const kelly = kellyFraction([{ p: 0.5, profit: 20 }, { p: 0.5, profit: -10 }], 10);
assert.ok(Math.abs(kelly - 0.25) <= 0.005 + 1e-9, "kelly 25%: " + kelly);
assert.equal(kellyUnits([{ p: 0.5, profit: 20 }, { p: 0.5, profit: -10 }], 10, 1000), 12);   // half of 25% of 1000 = 125 = 12 units of 10

assert.equal(robustProfit([100, 40, 70]), 40);
assert.equal(robustProfit([]), null);
assert.ok(riskAdjusted({ ev: 100, sd: 0 }) > riskAdjusted({ ev: 100, sd: 80 }));

// Allocation: spreads across ways, skips gambles, respects the capital and the share limit
const way = (key, invested, ev, sd, pProfit) => ({ key, invested, stats: { ev, sd, pProfit, worst: -invested, best: ev * 3 }, tier: tierOf({ ev, sd, pProfit, worst: -invested }) });
const plan = allocate([way("a", 100, 20, 5, 0.99), way("b", 100, 30, 10, 0.8), way("c", 100, 90, 200, 0.2), way("d", 100, -5, 5, 0.5)], 250, { maxShare: 0.4 });
assert.deepEqual(plan.picks.map((p) => p.way.key).sort(), ["a", "b"]);
assert.ok(plan.put <= 250 && plan.left >= 0);
close(plan.ev, 50, "expected profit of the plan");
assert.ok(plan.pAllProfit > 0.7 && plan.pAllProfit < 0.9);

console.log("risk: ok");
