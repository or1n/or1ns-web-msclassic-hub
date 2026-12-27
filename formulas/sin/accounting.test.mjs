import test from "node:test";
import assert from "node:assert/strict";
import { computeBuild, suggestUpgrades, resaleOf } from "./build.mjs";
import { optimizeBuild } from "./optimize.mjs";
import { slotWays, gearTotals } from "./ranking.mjs";

const scroll = (stat, tier, success, gain, price) => ({ slot: "gloves", stat, tier, success, gain, price });
const kb = {
  character: { pool: 253, base_str: 4, attack_power: 30, base_crit_rate: 0.2, base_crit_dmg: 0.55 },
  slot_labels: { gloves: "Gloves", claw: "Claw" }, scroll_stats: { gloves: ["watk", "dex"], claw: [] },
  items: [
    { id: "c", slot: "claw", name: "Claw", price: 1000, base: { watk: 34 } },
    { id: "g1", slot: "gloves", name: "Old", price: 100000, slots: 7, base: {} },
    { id: "g2", slot: "gloves", name: "New", price: 1000, slots: 7, base: { watk: 3 } },
  ],
  scrolls: [scroll("watk", "lesser", 1, 1, 5000000), scroll("dex", "lesser", 1, 1, 1000)], stars: [],
};
const worn = (over = {}) => ({ equips: { claw: { item: "c", owned: true }, gloves: { item: "g1", scrolls: { lesser: 5 }, scrollStat: "watk", ...over } } });

test("selling what you own keeps 97%", () => assert.equal(resaleOf(1000000), 970000));

test("a swapped-in piece starts clean: the old scrolls stay on the old one", () => {
  const sw = suggestUpgrades(kb, worn({ scrolls: { lesser: 1 }, owned: true }), { limit: 100 }).suggestions.find((s) => s.kind === "item" && s.item === "g2");
  if (sw) assert.deepEqual(sw.next.equips.gloves.scrolls, {});
});

test("another stat's scroll is not offered on a slot that already has scrolls", () => {
  const list = suggestUpgrades(kb, worn(), { limit: 100 }).suggestions;
  assert.equal(list.filter((s) => s.slot === "gloves" && s.stat === "dex" && s.kind !== "item" && !s.buys && s.item !== "g2").length, 0);
});

test("only scrolls added to an owned piece are charged", () => {
  const st = worn({ owned: true, ownedScrolls: JSON.stringify({ lesser: 5 }), scrolls: { lesser: 6 } });
  assert.equal(computeBuild(kb, st).cost.scrolls, 5000000);
});

test("the search also reaches past the budget, so bigger budgets differ", () => {
  const res = optimizeBuild(kb, { equips: { claw: { item: "c", owned: true } } }, { budget: 2000 });
  assert.ok(res.frontier.some((f) => f.cost > 2000));
  assert.ok(res.best.cost <= 2000);
});

test("an overall gives up the top and bottom worn", () => {
  const model = { avg: (t) => t.luk };
  const totals = gearTotals({ parts: [{ slot: "top", luk: 5 }] });
  const books = { luk: { slots: 0, variants: [{ g: 6, label: "base", price: 100, asks: 1, sold: 0 }] } };
  const [w] = slotWays({ model, totals, slot: "overall", worn: { name: "Top", stats: {}, resale: 0, removed: [{ slot: "top", stats: { luk: 5 } }] }, scrollsByStat: {}, candidates: [{ name: "O", base: {}, books }] });
  assert.equal(w.damage, 1);
});
