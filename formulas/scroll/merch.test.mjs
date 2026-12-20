import assert from "node:assert/strict";
import test from "node:test";
import { buildMarket, strictMarket } from "./engine.mjs";
import { tradeRow, priceGaps, byCondition, selfVsBuy } from "./merch.mjs";

const L = (price, s, g, extra = {}) => ({ price, slots: s, stock: 1, stats: { slots: s, watk: g }, ...extra });
const listings = [L(100, 1, 4), L(110, 1, 4), L(120, 1, 4), L(60, 1, 4), L(300, 0, 5), L(310, 0, 5), L(320, 0, 5), L(200, 1, 5), L(210, 1, 5), L(205, 1, 5)];
const sure = { label: "100%", tier: "lesser", success: 1, gain: 1, price: 20 };
const market = strictMarket(buildMarket(listings.filter((l) => l.slots !== 1 || l.stats.watk !== 5), { sellQuantile: 0.5, maxSlots: 1 }), { scrolls: [sure] });

test("tradeRow: buy, plan, sell at the state price, capital and odds", () => {
  const r = tradeRow({ price: 60, s: 1, g: 4, scrolls: [sure], market, cal: { clearDays: 2, perDay: 5 }, sellQ: 0.5 });
  assert.equal(r.steps[0], "100%");
  assert.equal(r.invested, 80);                       // price + the scroll
  assert.equal(r.sale, 310);                          // median of the (0, +5) state
  assert.equal(r.profit, 310 - 80);
  assert.equal(r.pProfit, 1); assert.equal(r.tier, "sure");
  assert.equal(r.sellDays, 1);                        // 2 days to clear the book x 0.5
});
test("tradeRow: a 10% scroll shows the risk (wins one try in ten, still pays on average)", () => {
  const gamble = { label: "10%", tier: "greater", success: 0.1, gain: 1, price: 5 };
  const ls = [...listings.filter((l) => l.slots !== 1 || l.stats.watk !== 5 ), ...[1000, 1000, 1000].map((p) => L(p, 0, 5)), ...[20, 20, 20].map((p) => L(p, 0, 4))].filter((l) => !(l.slots === 0 && l.stats.watk === 5 && l.price < 1000));
  const mk = strictMarket(buildMarket(ls, { sellQuantile: 0.5, maxSlots: 1 }), { scrolls: [gamble] });
  const r = tradeRow({ price: 30, s: 1, g: 4, scrolls: [gamble], market: mk });
  assert.ok(Math.abs(r.pProfit - 0.1) < 1e-9);
  assert.ok(r.profit > 0 && r.tier === "gamble");
  assert.ok(r.worst < 0 && r.best > 0);
});
test("priceGaps: only listings far under their own state's median, with 3+ in the state", () => {
  const gaps = priceGaps(listings, { maxSlots: 1 });
  assert.equal(gaps.length, 1); assert.equal(gaps[0].price, 60); assert.equal(gaps[0].median, 105); assert.ok(gaps[0].gapPct > 0.4);
  assert.equal(priceGaps([L(10, 1, 4), L(100, 1, 4)], { maxSlots: 1 }).length, 0);
});
test("byCondition splits clean below / at / above average and pre-scrolled", () => {
  const many = [...Array.from({ length: 9 }, (_, i) => L(100 + i, 7, 20 + i)), L(500, 3, 24)];
  const kinds = Object.fromEntries(byCondition(many, { maxSlots: 7 }).map((x) => [x.kind, x.n]));
  assert.equal(kinds["pre-scrolled"], 1); assert.ok(kinds["below average"] > 0 && kinds["above average"] > 0 && kinds.average > 0);
  assert.equal(Object.values(kinds).reduce((a, b) => a + b, 0), 10);
});
test("selfVsBuy", () => {
  assert.deepEqual(selfVsBuy({ makeCost: 5, finished: 9 }), { verdict: "scroll", saving: 4 });
  assert.deepEqual(selfVsBuy({ makeCost: 9, finished: 5 }), { verdict: "buy finished", saving: 4 });
  assert.equal(selfVsBuy({ makeCost: null, finished: null }).verdict, "unreachable");
});
