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

import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { relinkItem } from "./item-index.mjs";
import { linkAltItems } from "./item-cleanup.mjs";

test("(Alt) and (Test) items are tied to the item of that name: a free game item, else the one hub item; unclear ones are left", () => {
  const dir = mkdtempSync(join(tmpdir(), "alt-")); const db = openDb(join(dir, "t.db"));
  try {
    db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, kind TEXT, cash INTEGER, json TEXT NOT NULL)");
    db.exec(`INSERT INTO game_items (game_id, name, kind, cash, json) VALUES (10, 'Aqua Jeans', 'Eqp', 1, '{}'), (20, 'Bird Nest', 'Eqp', 1, '{}'), (21, 'Bird Nest', 'Eqp', 1, '{}'), (30, 'Dup', 'Eqp', 1, '{}')`);
    const ins = db.prepare("INSERT INTO items (id, name, category, game_id, listings, updated_at) VALUES (?, ?, 'Other', ?, ?, '2026-12-01')");
    ins.run(1, "Aqua Jeans", 10, 0); ins.run(2, "Aqua Jeans (Alt)", 99, 0);          // gid 99 is not in the game files: merged into item 1
    ins.run(3, "Bird Nest", 20, 0); ins.run(4, "Bird Nest (Alt)", null, 0);           // game item 21 is free: it is the alt's game id
    ins.run(5, "Dup", 30, 0); ins.run(6, "Dup", null, 0); ins.run(7, "Dup (Test)", null, 0);   // two hub items of that name: unclear
    ins.run(8, "Priced (Alt)", null, 3); ins.run(9, "Priced", null, 0);               // the alt has listings of its own: left
    const r = linkAltItems(db, relinkItem);
    assert.equal(r.linked, 1); assert.equal(r.merged, 1);
    assert.equal(db.prepare("SELECT game_id, name FROM items WHERE id = 4").get().game_id, 21);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM items WHERE id = 2").get().c, 0);
    assert.equal(db.prepare("SELECT new_id FROM item_merges WHERE old_id = 2").get().new_id, 1);
    assert.deepEqual(r.left.map((x) => x.id).sort(), [7, 8]);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

import { removeNonGameItems } from "./item-cleanup.mjs";
test("items whose game id is not in the game files go with their rows, archived first; nothing happens without the game files loaded", () => {
  const dir = mkdtempSync(join(tmpdir(), "ng-")); const db = openDb(join(dir, "t.db"));
  try {
    db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, kind TEXT, cash INTEGER, json TEXT NOT NULL)");
    const ins = db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (?, ?, 'Other', ?, '2026-12-01')"); ins.run(1, "Real", 10); ins.run(2, "Ghost", 99); ins.run(3, "Site only", null);
    let saw = null; assert.equal(removeNonGameItems(db, (a) => { saw = a; }).removed, 0, "game files not loaded: nothing removed"); assert.equal(saw, null);
    const g = db.prepare("INSERT INTO game_items (game_id, name, kind, cash, json) VALUES (?, 'x', 'Eqp', 0, '{}')"); db.exec("BEGIN"); for (let i = 0; i < 4000; i++) g.run(100000 + i); g.run(10); db.exec("COMMIT");
    const r = removeNonGameItems(db, (a) => { saw = a; });
    assert.equal(r.removed, 2); assert.deepEqual(saw.items.map((x) => x.id), [2, 3]);   // 2: game id not in the files; 3: no game id and a name the game does not have
    assert.deepEqual(db.prepare("SELECT id FROM items ORDER BY id").all().map((x) => x.id), [1], "only the item the game has stays");
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

import { gameNameSet, inGameFiles } from "./item-cleanup.mjs";
import { upsertItems } from "./db.mjs";
test("a new item whose name is not in the game files is never created; known items still update; no game files means no refusal", () => {
  const dir = mkdtempSync(join(tmpdir(), "gn-")); const db = openDb(join(dir, "t.db"));
  try {
    upsertItems(db, [{ id: 1, name: "Anything", category: "Other" }]);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM items").get().c, 1, "no game files loaded: everything is accepted");
    db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, kind TEXT, cash INTEGER, json TEXT NOT NULL)");
    const g = db.prepare("INSERT INTO game_items (game_id, name, kind, cash, json) VALUES (?, ?, 'Eqp', 0, '{}')"); db.exec("BEGIN"); for (let i = 0; i < 4000; i++) g.run(100000 + i, "Filler " + i); g.run(5, "Zelya’s Bronze Statue"); db.exec("COMMIT");
    const names = gameNameSet(db);
    assert.equal(inGameFiles(names, { name: "Zelya's Bronze Statue" }), true, "quotes and case do not matter");
    assert.equal(inGameFiles(names, { name: "Zelya's Bronze Statue (Alt)" }), true);
    assert.equal(inGameFiles(names, { name: "Made Up Hat" }), false);
    upsertItems(db, [{ id: 2, name: "Made Up Hat", category: "Cap" }, { id: 3, name: "Zelya's Bronze Statue", category: "Ins" }, { id: 1, name: "Anything", usual: 5 }]);
    assert.deepEqual(db.prepare("SELECT id FROM items ORDER BY id").all().map((x) => x.id), [1, 3], "the made-up item is refused, the real one created, the existing one updated");
    assert.equal(db.prepare("SELECT usual FROM items WHERE id = 1").get().usual, 5);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
test("nameKey: gender suffix, for Transformation and known spellings share one key", async () => {
  const { nameKey } = await import("./item-cleanup.mjs");
  assert.equal(nameKey("Red Silky Boots for Transformation"), nameKey("Red Silky Boots"));
  assert.equal(nameKey("Futuroid Gloves (F)"), nameKey("Futuroid Gloves"));
  assert.equal(nameKey("Blue Celeberation Hanbok (Test)"), nameKey("Blue Celebration Hanbok"));
  assert.equal(nameKey("Roll-Up Jean (Test)"), nameKey("Rolled-Up Jeans"));
});

test("an (Alt) item tied to a game item takes the game's name, unless another item holds it", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, game_id INTEGER, listings INTEGER); CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT)");
  db.exec("INSERT INTO game_items VALUES (1, 'Dress Pants'), (2, 'Blue Potion'), (3, 'Blue Potion')");
  db.exec("INSERT INTO items VALUES (10, 'Dress Pants (Alt)', 1, 0), (20, 'Blue Potion', 2, 0), (30, 'Blue Potion (Alt)', 3, 0)");
  assert.equal(linkAltItems(db, () => {}, { dry: true }).renamed, 1);
  assert.equal(linkAltItems(db, () => {}).renamed, 1);
  assert.deepEqual(db.prepare("SELECT name FROM items ORDER BY id").all().map((r) => r.name), ["Dress Pants", "Blue Potion", "Blue Potion (Alt)"]);
  assert.equal(db.prepare("SELECT item_id FROM item_aliases WHERE alias = 'Dress Pants (Alt)'").get().item_id, 10);
  db.close();
});
