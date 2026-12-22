// Wiki read routes: the memo answers the same bytes twice and the second answer is fast; indexes of m42 make the name lookup use an index.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createMemo } from "./lib/memo.mjs";
import { SQL } from "./lib/migrations-pending/m42-lookup-indexes.mjs";

test("memo: same entry, build runs once, second read is fast", () => {
  const m = createMemo(); let builds = 0;
  const build = () => { builds++; return { rows: Array.from({ length: 20000 }, (_, i) => ({ i, n: "x" + i })) }; };
  const a = m.get("k", { ttl: 1e6, version: () => 1 }, build);
  const t = performance.now(); const b = m.get("k", { ttl: 1e6, version: () => 1 }, build); const dt = performance.now() - t;
  assert.equal(builds, 1); assert.equal(a.text, b.text); assert.ok(dt < 20, "memo hit " + dt);
  m.get("k", { ttl: 1e6, version: () => 2 }, build); assert.equal(builds, 2);
});
test("m42: LOWER(name) lookup uses the index", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, usual INTEGER); CREATE TABLE game_items(game_id INTEGER, name TEXT); CREATE TABLE cards(item_id INTEGER, json TEXT);");
  const ins = db.prepare("INSERT INTO items(name) VALUES (?)"); db.exec("BEGIN"); for (let i = 0; i < 20000; i++) ins.run("Item " + i); db.exec("COMMIT");
  db.exec(SQL);
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT id FROM items WHERE LOWER(name) = LOWER(?)").all("x").map((r) => r.detail).join(" ");
  assert.match(plan, /items_name_lower/);
  const q = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?)"); const t = performance.now(); for (let i = 0; i < 500; i++) q.get("item " + i); assert.ok(performance.now() - t < 500);
});
