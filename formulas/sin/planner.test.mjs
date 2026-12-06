import assert from "node:assert/strict";
import { expectedCostToFinish, comparePaths, buyPartialCost, affordable, starSets, maxDamage, chance, cozyItemUrl, parseMarketExport, lowestPrice } from "./math.mjs";

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);

// One 10% scroll, no resale: expected scrolls = 1/p = 10 -> 10 * 100 = 1000 meso.
close(expectedCostToFinish({ s: 100, p: 0.1, k: 1 }), 1000, "10% pass cost");

// With item price 1000, scroll 100, resale 500: (1000+100)/0.1 - 500*0.9/0.1 = 11000 - 4500 = 6500.
close(expectedCostToFinish({ C: 1000, s: 100, p: 0.1, k: 1, R: 500 }), 6500, "10% with resale");

// 100% scrolls: k=2 always succeeds, so 2 scrolls of 10 = 20 (item free).
close(expectedCostToFinish({ s: 10, p: 1, k: 2 }), 20, "100% two slots");

// 60% scrolls, k=2, scroll 1: runs cost 1.6 scrolls expected, run chance 0.36 -> 1.6/0.36.
close(expectedCostToFinish({ s: 1, p: 0.6, k: 2 }), 1.6 / 0.36, "60% two slots");

// Higher odds never cost more per finished slot than lower odds (same scroll price).
assert.ok(expectedCostToFinish({ s: 100, p: 0.6, k: 3 }) < expectedCostToFinish({ s: 100, p: 0.1, k: 3 }));

const paths = comparePaths({ clean: 1000, scroll10: { price: 100 }, scroll60: { price: 100 }, scroll100: { price: 100 }, slotsLeft: 2 });
assert.ok(paths.tenPercentUntilPass && paths.sixtyPercentToFinish && paths.hundredPercentToFinish);

// Buying a listing with 0 open slots costs just the listing.
assert.equal(buyPartialCost({ listing: 500, slotsLeft: 0, scrollPrice: 10, p: 0.6 }), 500);

assert.deepEqual(affordable(1000, 300), { count: 3, left: 100, unitCost: 300 });
assert.equal(affordable(1000, 0).count, 0);

assert.deepEqual(starSets(2000, 700), { sets: 3, total: 2100, over: 100 });
assert.deepEqual(starSets(0, 700), { sets: 0, total: 0, over: 0 });

// Damage convention: (4*10 + 5) * 100 / 100 = 45
assert.equal(maxDamage({ primary: 10, secondary: 5, weaponAttack: 100 }), 45);

assert.equal(chance(60), 0.6);
assert.throws(() => chance(0));
assert.throws(() => expectedCostToFinish({ s: 1, p: 0, k: 1 }));

assert.equal(cozyItemUrl(699), "https://cozy.markets/items/699");
assert.equal(cozyItemUrl(1296, "#listings"), "https://cozy.markets/items/1296#listings");
assert.throws(() => cozyItemUrl("abc"));

const exp = parseMarketExport({
  format: "msclassic-market-v1",
  items: [{ item_id: 1296, item_name: "Brown China Pants", listings: [{ price: "900000" }, { price: 850000 }] }],
});
assert.equal(exp.length, 1);
assert.equal(exp[0].url, "https://cozy.markets/items/1296");
assert.equal(lowestPrice(exp[0].listings), 850000);
assert.throws(() => parseMarketExport({ format: "other", items: [] }));

console.log("planner tests passed");
