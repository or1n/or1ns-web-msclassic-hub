import { test } from "node:test";
import assert from "node:assert/strict";
import { filterChanges } from "./patch-changes.mjs";

const rows = [{ date: "2026-03-01", type: "buff", text: "Haste up" }, { date: "2026-01-10", type: "nerf", text: "Slow", entity: "Slime" }];
const get = (q) => (k) => q[k] || null;

test("filterChanges: until cuts newer rows before any paging, inclusive", () => {
  assert.deepEqual(filterChanges(rows, get({ until: "2026-01-10" })).map((r) => r.text), ["Slow"]);
  assert.equal(filterChanges(rows, get({ since: "2026-01-10", until: "2026-03-01" })).length, 2);
  assert.equal(filterChanges(rows, get({ q: "slime", type: "nerf" })).length, 1);
});
