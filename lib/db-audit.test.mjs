// The link audit finds rows on merged ids and game-id site rows on the wrong item, and fixLinks repairs both in one transaction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { auditLinks, fixLinks } from "./db-audit.mjs";

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, game_id INTEGER, meowdb_id INTEGER);
    CREATE TABLE item_merges (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL, merged_at TEXT NOT NULL);
    CREATE TABLE item_ids (item_id INTEGER NOT NULL, site TEXT NOT NULL, site_id TEXT NOT NULL, name TEXT, checked_at TEXT NOT NULL, PRIMARY KEY (site, site_id));
    CREATE TABLE sales (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, sig TEXT NOT NULL, UNIQUE (item_id, sig));
    INSERT INTO items VALUES (10, 'Ten', 1002000, 1002000), (20, 'Twenty', 1002001, 1002001);
    INSERT INTO item_merges VALUES (5, 9, 'x'), (9, 10, 'x');
    INSERT INTO sales (item_id, sig) VALUES (5, 'a'), (10, 'b');
    INSERT INTO item_ids VALUES (10, 'meso.watch', '1002001', 'Twenty', 'x'), (20, 'game', '1002001', 'Twenty', 'x');`);
  return db;
}

test("audit counts merged refs, chains and wrong game-id links", () => {
  const a = auditLinks(setup());
  assert.equal(a.merged_refs.sales, 1);
  assert.equal(a.merges.chained, 1);
  assert.equal(a.sites["meso.watch"].wrong_item, 1);
  assert.ok(a.problems >= 3);
});

test("fixLinks moves rows to the live item and leaves a clean audit", () => {
  const db = setup();
  const changed = fixLinks(db);
  assert.equal(changed.sales_merged, 1);
  assert.equal(changed["item_ids_meso.watch"], 1);
  assert.equal(db.prepare("SELECT item_id FROM sales WHERE sig = 'a'").get().item_id, 10);
  assert.equal(db.prepare("SELECT item_id FROM item_ids WHERE site = 'meso.watch'").get().item_id, 20);
  assert.equal(auditLinks(db).problems, 0);
});

test("audit reads the canonical layer: twins are coverage, a canon id that differs from items.game_id is a problem", () => {
  const db = setup();
  db.exec(`CREATE TABLE item_canon (item_id INTEGER PRIMARY KEY, canon_id INTEGER, state TEXT NOT NULL, how TEXT, reason TEXT, candidates_json TEXT, resolved_at TEXT NOT NULL);
    INSERT INTO item_canon VALUES (10, 1002000, 'resolved', 'x', NULL, NULL, 't'), (20, NULL, 'ambiguous', NULL, 'male/female twins: nothing says which', NULL, 't');`);
  const base = auditLinks(db).problems;
  const a = auditLinks(db);
  assert.equal(a.identity.male_female_ambiguous, 1);
  assert.equal(a.identity.disagrees_with_items_game_id, 1);   // item 20 has game id 1002001 but no canon id
  assert.equal(a.problems, base);
  db.exec("UPDATE item_canon SET canon_id = 1002001, state = 'resolved', reason = NULL WHERE item_id = 20");
  assert.equal(auditLinks(db).identity.disagrees_with_items_game_id, 0);
});
