import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { isJunkName, cleanupJunkItems, linkNamePairs } from "./item-cleanup.mjs";

const make = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, game_id INTEGER);
    CREATE TABLE prices (item_id INTEGER, price INTEGER);
    CREATE TABLE item_ids (item_id INTEGER, site TEXT, site_id TEXT);
    CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT);`);
  return db;
};
test("junk names: unnamed game rows and menu words, never a real item", () => {
  for (const n of ["(no name) 100000", "Ad preferences", "Tier List", "EN", "·", "", null]) assert.equal(isJunkName(n), true, String(n));
  for (const n of ["Green China", "Natalie's Fashion Box (M)", "Stylish Iron (Alt)", "Items of Fate"]) assert.equal(isJunkName(n), false, n);
});
test("junk items nothing refers to are deleted; one with a price is kept and reported", () => {
  const db = make();
  db.exec("INSERT INTO items VALUES (1, '(no name) 5', NULL), (2, 'Tier List', NULL), (3, 'Green China', 1040076), (4, 'Prices', NULL); INSERT INTO prices VALUES (4, 100); INSERT INTO item_ids VALUES (1, 'cozy', '5'), (3, 'cozy', '9')");
  const r = cleanupJunkItems(db);
  assert.equal(r.deleted, 2); assert.deepEqual(r.kept, [{ id: 4, name: "Prices" }]);
  assert.deepEqual(db.prepare("SELECT id FROM items ORDER BY id").all().map((x) => x.id), [3, 4]);
  assert.deepEqual(db.prepare("SELECT item_id FROM item_ids").all().map((x) => x.item_id), [3], "the id map of a deleted item goes with it");
});
test("male and female pieces get their own game ids, in order; a lone or uneven name is left alone", () => {
  const db = make();
  db.exec(`INSERT INTO items VALUES (948, 'Red Cloth Vest', NULL), (957, 'Red Cloth Vest', NULL), (5, 'Odd', NULL), (6, 'Odd', NULL);
    INSERT INTO game_items VALUES (1040010, 'Red Cloth Vest'), (1041011, 'Red Cloth Vest'), (7, 'Odd')`);
  assert.equal(linkNamePairs(db).linked, 2);
  assert.deepEqual(db.prepare("SELECT id, game_id FROM items WHERE name = 'Red Cloth Vest' ORDER BY id").all().map((x) => [x.id, x.game_id]), [[948, 1040010], [957, 1041011]]);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM items WHERE name = 'Odd' AND game_id IS NOT NULL").get().c, 0);
  assert.equal(linkNamePairs(db).linked, 0);
});
