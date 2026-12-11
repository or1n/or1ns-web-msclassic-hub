import test from "node:test";
import assert from "node:assert/strict";
import { slotWays, fillBudget, bestScroll } from "./ranking.mjs";

const model = { avg: (t) => 100 + 10 * t.watk + 1000 * t.critRate };
const totals = { watk: 20, luk: 0, str: 0, dexFree: 0, dexReq: 0, critRate: 0, critDmg: 0 };
test("scroll and replace ways, crit converted from percent points", () => {
  const ways = slotWays({ model, totals, slot: "gloves", worn: { name: "Old", stats: { watk: 2 }, slotsLeft: 1, resale: 1000 },
    scrollsByStat: { watk: [{ label: "L", success: 1, gain: 1, price: 10000 }] },
    candidates: [{ name: "New", base: {}, books: { critRate: { slots: 0, variants: [{ g: 1, price: 5000, label: "base", asks: 3, sold: 3, askMin: 2000, soldMedian: 5000 }] } } }] });
  const sc = ways.find((w) => w.kind === "scroll"), rep = ways.find((w) => w.kind === "replace"), bar = ways.find((w) => w.kind === "bargain");
  assert.equal(sc.damage, 10); assert.equal(rep.damage, 10 - 20); assert.ok(bar);   // +1% crit = 10, minus the 2 W.ATK given up = -20
  assert.equal(fillBudget(ways, 15000).pick.length, 1);
});
test("chaos priced with the item it can destroy", () => {
  const b = bestScroll([{ label: "C", success: 0.1, gain: 5, price: 1000, destroyOnFail: 0.5 }, { label: "L", success: 1, gain: 1, price: 2000 }], 100000);
  assert.equal(b.label, "L");
});
