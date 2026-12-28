import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, searchIndex, indexFor } from "./search-index.mjs";

const rows = [{ id: 1, name: "Red Potion", category: "Use" }, { id: 2, name: "Potion of Might", category: "Use" }, { id: 3, name: "Blue Potion", category: "Use" }, { id: 40, name: "Claw", category: "Claw" }, { id: 5, name: "" }];

test("search: id first, then prefix, then contains; blanks skipped", () => {
  const ix = buildIndex(rows, "v1");
  assert.equal(ix.size, 4);
  assert.deepEqual(searchIndex(ix, "potion").map((h) => h.id), [2, 1, 3]);
  assert.equal(searchIndex(ix, "40")[0].name, "Claw");
  assert.deepEqual(searchIndex(ix, "  "), []);
  assert.equal(searchIndex(ix, "potion", 1).length, 1);
  assert.deepEqual(Object.keys(searchIndex(ix, "claw")[0]), ["id", "name", "category"]);
});

test("search: the index is rebuilt only when the version changes", () => {
  let built = 0; const rowsOf = () => { built++; return rows; };
  indexFor(() => "a", rowsOf); indexFor(() => "a", rowsOf); assert.equal(built, 1);
  indexFor(() => "b", rowsOf); assert.equal(built, 2);
});

test("search shows a (Test) item without the marker and still finds it", () => {
  const ix = buildIndex([{ id: 9, name: "Old Boots (Test)", category: "Equip" }], "t");
  assert.equal(searchIndex(ix, "old boots")[0].name, "Old Boots");
});
