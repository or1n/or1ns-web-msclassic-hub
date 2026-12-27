import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { ensureGameTables } from "./game-import.mjs";
import { loadEvidence, classify, availabilityIndex, setOverride, resetAvailability } from "./availability.mjs";

const place = (r) => ({ top: r.category === "Hat" ? "Equip" : r.category === "Scroll" ? "Use" : "Other" });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "av-")), DATA = join(dir, "data");
  mkdirSync(join(DATA, "reference"), { recursive: true });
  writeFileSync(join(DATA, "reference", "npc-shops.json"), JSON.stringify({ shops: [{ items: [{ name: "Shop Hat" }] }] }));
  writeFileSync(join(DATA, "reference", "crate-index.json"), JSON.stringify({ items: [{ name: "Crate Hat", game_id: 1000009 }] }));
  const db = openDb(join(dir, "t.db"));
  ensureGameTables(db);
  const it = db.prepare("INSERT INTO items (id, name, category, usual, game_id, meowdb_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, '2026-12-01')");
  it.run(1, "GM Hat", "Hat", null, 1000001, 1); it.run(2, "Plain Hat", "Hat", null, 1000002, 2); it.run(3, "Market Hat", "Hat", 500, 1000003, 3);
  it.run(4, "Shop Hat", "Hat", null, 1000004, 4); it.run(5, "Crafted Hat", "Hat", null, 1000005, 5); it.run(6, "Gone Hat", "Hat", null, 1000006, 6);
  it.run(7, "Crate Hat", "Hat", null, 1000009, 7); it.run(8, "Odd Scroll", "Scroll", null, 2000001, 8); it.run(9, "Cash Hat", "Hat", null, 1000010, 9); it.run(10, "Dropped Hat", "Hat", null, 1000011, 10);
  db.exec("INSERT INTO game_items (game_id, name, kind, json) VALUES (1000005, 'Crafted Hat', 'Eqp', '{}'), (1000006, 'Gone Hat', 'Eqp', '{}')");
  const rec = db.prepare("INSERT INTO game_recipes (discipline, level, seq, item_id, json) VALUES (92000000, ?, 0, ?, '{}')");
  rec.run(1, 1000005); rec.run(10, 1000006);
  const card = db.prepare("INSERT INTO cards (item_id, json, captured_at, permission_status) VALUES (?, ?, '2026-12-01', 'x')");
  card.run(1, JSON.stringify({ stats: { str: { value: 999 } }, drops: [], buy: [], tags: ["Untradeable"] }));
  card.run(9, JSON.stringify({ stats: {}, drops: [], buy: [], tags: ["Not currently sold"] }));
  card.run(10, JSON.stringify({ stats: {}, drops: [{ mob: "Slime" }], buy: [], tags: [] }));
  return { db, DATA };
}

test("the rule: market, shop, recipe, crate, drop and cash all make an item available; nothing on record does not", () => {
  const { db, DATA } = fixture(), idx = availabilityIndex(db, DATA, place), why = (id) => idx.get(id);
  assert.equal(why(1).available, false); assert.equal(why(1).strong, true); assert.match(why(1).reason, /GM or test/); assert.equal(why(1).hide, true);
  assert.equal(why(2).available, false); assert.equal(why(2).strong, false); assert.equal(why(2).hide, true, "unavailable equipment is hidden");
  for (const id of [3, 4, 5, 7, 9, 10]) assert.equal(why(id).available, true, "item " + id);
  assert.equal(why(6).available, false, "a recipe marked unavailable is no way to get it");
  assert.equal(why(8).available, false); assert.equal(why(8).hide, false, "outside equipment it is listed but not hidden");
  db.close();
});

test("your correction wins over the rule, both ways, and can be undone", () => {
  const { db, DATA } = fixture();
  setOverride(DATA, 2, true); let idx = availabilityIndex(db, DATA, place);
  assert.equal(idx.get(2).available, true); assert.equal(idx.get(2).by, "you");
  setOverride(DATA, 3, false); idx = availabilityIndex(db, DATA, place);
  assert.equal(idx.get(3).available, false); assert.equal(idx.get(3).hide, true, "marked by you: hidden");
  setOverride(DATA, 2, null); setOverride(DATA, 3, null); idx = availabilityIndex(db, DATA, place);
  assert.equal(idx.get(2).available, false); assert.equal(idx.get(3).available, true);
  resetAvailability(); db.close();
});

test("classify can be called on its own", () => {
  const { db, DATA } = fixture(), ev = loadEvidence(db, DATA);
  assert.equal(classify({ id: 99, name: "Nothing", game_id: 5 }, ev, "Equip").hide, true);
  assert.equal(classify({ id: 99, name: "Nothing", game_id: 5, usual: 10 }, ev, "Equip").available, true);
  db.close();
});
