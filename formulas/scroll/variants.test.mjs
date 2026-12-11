import test from "node:test";
import assert from "node:assert/strict";
import { buildMarket } from "./engine.mjs";
import { variantBook, variantRoutes, mergeBase, normStats } from "./variants.mjs";

test("variants group clean items by delta from base", () => {
  const obs = [12, 12, 12, 10, 10, 9, 9].map((g, i) => ({ price: g * 1000 + i, stats: { watk: g, slots: 7 }, kind: i % 2 ? "sold" : "ask" }))
    .concat([{ price: 1, stats: { watk: 20, slots: 3 }, kind: "ask" }]);
  const b = variantBook(obs, { base: { watk: 10 }, stat: "watk", slots: 7 });
  assert.deepEqual(b.variants.map((v) => v.delta), [-1, 0]);   // +2 with nothing at +1 is a gap: doubtful
  assert.deepEqual(b.doubtful.map((v) => v.delta), [2]);
  assert.equal(b.variants[0].label, "below average");
});
test("routes: a 100% scroll that adds more than it costs is taken", () => {
  const listings = [];
  for (let s = 0; s <= 2; s++) for (let g = 8; g <= 14; g++) for (let k = 0; k < 3; k++) listings.push({ price: 1000 * 2 ** (g - 8) * (1 + s / 10), slots: s, stats: { watk: g } });
  const market = buildMarket(listings, { minListings: 1 });
  const book = { slots: 2, variants: [{ delta: 0, g: 10, price: 4000 }] };
  const [r] = variantRoutes({ book, scrolls: [{ id: "l", label: "L", success: 1, gain: 1, price: 100 }], market });
  assert.equal(r.firstScroll, "L"); assert.equal(r.gain, 2); assert.ok(r.profit > 0);
});
test("base merge prefers cozy, fills from meowdb; meso.watch stats normalise", () => {
  const m = mergeBase({ watk: 10 }, { w_atk: 11, upgrade_slots: 7 });
  assert.deepEqual(m.stats, { watk: 10, slots: 7 });
  assert.deepEqual(normStats({ st: { watk: 73 }, sl: 7 }), { watk: 73, slots: 7 });
});
test("sold prices override asks per state", async () => {
  const { soldAwareMarket } = await import("./variants.mjs");
  const m = soldAwareMarket({ price: () => ({ value: 100, conf: "listed" }) }, [1, 2, 3].map((i) => ({ price: 40 + i, slots: 7, stats: { watk: 10 } })), { stat: "watk" });
  assert.equal(m.price(7, 10).value, 42); assert.equal(m.price(7, 11).value, 100);
});
test("clean rolls with a gap are doubtful; scrolled states listed apart", () => {
  const o = (g, s, price = 100) => ({ price, stats: { critRate: g, slots: s }, kind: "ask" });
  const b = variantBook([o(2, 5), o(3, 5), o(7, 5), o(5, 3), o(9, 0)], { base: { critRate: 2 }, stat: "critRate", slots: 5 });
  assert.deepEqual(b.variants.map((v) => v.delta), [0, 1]);
  assert.deepEqual(b.doubtful.map((v) => v.delta), [5]);
  assert.deepEqual(b.scrolled.map((v) => [v.s, v.g, v.label]), [[3, 5, "partly scrolled"], [0, 9, "fully scrolled"]]);
});
