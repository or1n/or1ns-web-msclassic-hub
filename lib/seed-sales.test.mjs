// The hand-copied sale goes through the normal ingest: one crate run with its dates, prices and every rate; seeding twice changes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { seedSales, RATES_49640 } from "./seed-sales.mjs";
import { rebuildCrates, buildCrateIndex } from "./crate-index.mjs";

test("sale 49640 becomes one crate run with 50 rated items", () => {
  const DATA = mkdtempSync(join(tmpdir(), "seed-"));
  try {
    assert.equal(seedSales(DATA), 1); assert.equal(seedSales(DATA), 0, "idempotent");
    rebuildCrates(DATA);
    const { crates } = JSON.parse(readFileSync(join(DATA, "reference", "crate-index.json"), "utf8"));
    assert.equal(crates.length, 1);
    const c = crates[0];
    assert.equal(c.crate, "Mystery Fashion Crate"); assert.equal(c.start, "2026-12-23T08:00Z"); assert.equal(c.end, "2027-01-06T07:59Z");
    assert.deepEqual(c.prices.map((p) => [p.qty, p.amount, p.was]), [[1, 3500, null], [11, 35000, 38500]]);
    assert.equal(c.items.length, RATES_49640.length); assert.equal(RATES_49640.length, 50);
    assert.deepEqual(c.items.map((i) => [i.name, Math.round(i.rate * 1000) / 10]), RATES_49640);
    assert.equal(Math.round(c.items.reduce((a, i) => a + i.rate, 0) * 1000) / 1000, 1, "100 percent in all");
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});

test("a rates table inside a sale page rates that page's crates only", () => {
  const sale = (url) => ({ title: "MYSTERY FASHION CRATE", start: url, end: null, prices: [], url, crate: true, sets: [["A", "B"]] });
  const { crates } = buildCrateIndex([sale("u1"), sale("u2")], [{ url: "u2", own: "u2", items: [{ name: "A", rate: 0.5 }] }]);
  assert.deepEqual(crates.map((c) => c.items[0].rate), [null, 0.5]);
});
