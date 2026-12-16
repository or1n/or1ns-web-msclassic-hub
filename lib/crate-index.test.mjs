import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCrateIndex } from "./crate-index.mjs";

test("a name that holds the word 'and' stays one item when the rates post knows it", () => {
  const sale = { crate: true, title: "HOLIDAY MYSTERY FASHION CRATE UPDATE", start: "2026-12-16T08:00Z", end: "2026-12-30T07:59Z", prices: [], sets: [["Santa Hat", "Preppy Red", "White"], ["Red", "Black Warm-ups", "Snow Earrings"]] };
  const rates = { url: "u", title: "HOLIDAY MYSTERY FASHION CRATE RATES", items: [{ name: "Santa Hat", rate: 0.02 }, { name: "Preppy Red and White", rate: 0.025 }, { name: "Red and Black Warm-ups", rate: 0.025 }, { name: "Snow Earrings", rate: 0.01 }] };
  const { crates, items } = buildCrateIndex([sale], [rates]);
  assert.deepEqual(crates[0].items.map((i) => i.name), ["Santa Hat", "Preppy Red and White", "Red and Black Warm-ups", "Snow Earrings"]);
  assert.equal(crates[0].items[1].rate, 0.025);
  assert.equal(items.length, 4);
});
