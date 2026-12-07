// Scroll engine: a mostly failed item is not priced like a god-scrolled one.
import assert from "node:assert/strict";
import { buildMarket, strictMarket } from "../formulas/scroll/engine.mjs";

const L = (n, price, slots, watk) => Array.from({ length: n }, () => ({ price, slots, stats: { watk } }));
// clean 7-slot items at 50K; failed-out items (0 slots, base 20) at 30K; god items (0 slots, +10) at 2M
const listings = [...L(5, 50000, 7, 20), ...L(4, 30000, 0, 20), ...L(3, 2000000, 0, 30)];
const scrolls = [{ id: "lesser", success: 1, gain: 1, price: 55000 }, { id: "60", success: 0.6, gain: 2, price: 20000 }];
const m = buildMarket(listings, { stat: "watk", sellQuantile: 0.25 });

// log interpolation: one point above the failed item is close to the failed item, not 10% of the way to 2M (~227K)
const raw = m.price(0, 21).value;
assert.ok(raw < 50000, `interpolated 0 slots +1 should stay near 30K, got ${raw}`);

// cost to make: never more than a clean item plus one 100% scroll
const strict = strictMarket(m, { scrolls, capByMake: true });
const v = strict.price(0, 21).value;
assert.ok(strictMarket(m, { scrolls }).price(0, 21).value >= v, "without capByMake there is no ceiling from the make cost");
assert.ok(v <= 50000 + 55000, `0 slots +1 capped by clean + one 100% scroll, got ${v}`);
assert.equal(strict.price(7, 20).value, 50000, "a listed clean item keeps its price");
console.log("scroll engine: passed", Math.round(raw), Math.round(v));
