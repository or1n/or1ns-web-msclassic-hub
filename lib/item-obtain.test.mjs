import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { obtainOf } from "./item-obtain.mjs";

test("obtain links an item to NPC shops, drops, quests and crafting", () => {
  const DATA = mkdtempSync(join(tmpdir(), "obtain-")); mkdirSync(join(DATA, "reference"));
  writeFileSync(join(DATA, "reference", "npc-shops.json"), JSON.stringify({ shops: [{ title: "LucyGrocer", town: "Maple Road", map: "Amherst", active: true, items: [{ name: "Red Potion", price: 50 }] }] }));
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE cards (item_id INTEGER PRIMARY KEY, json TEXT); CREATE TABLE game_quests (id INTEGER PRIMARY KEY, name TEXT, json TEXT); CREATE TABLE game_quest_items (quest_id INTEGER, phase TEXT, seq INTEGER, item_id INTEGER, count INTEGER)");
  db.prepare("INSERT INTO cards VALUES (7, ?)").run(JSON.stringify({ buy: [{ npc_id: 508, npc: "Harry", map: "Perion", price: 7500, active: true }], drops: [{ monster_id: 30, monster: "Fire Boar", one_in: 100, active: true }] }));
  db.prepare("INSERT INTO game_quests VALUES (1, 'Help Heena', ?)").run(JSON.stringify({ rewards: { items: [{ id: 2000000, count: -3 }] } }));
  db.prepare("INSERT INTO game_quests VALUES (2, 'Gather', '{}')").run();   // a quest that only takes the item: no row
  db.prepare("INSERT INTO game_quest_items VALUES (1, 'reward', 0, 2000000, 3)").run();
  db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, kind TEXT); CREATE TABLE game_skills (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE game_recipes (discipline INTEGER, level INTEGER, seq INTEGER, item_id INTEGER, count INTEGER, exp INTEGER, meso INTEGER, json TEXT)");
  db.exec("INSERT INTO game_items VALUES (10, 'Bronze Ore', 'Etc'), (1, 'Bronze Ingot', 'Etc'), (11, 'Bronze Bar', 'Etc'); INSERT INTO game_skills VALUES (92000000, 'Smithing')");
  const rec = db.prepare("INSERT INTO game_recipes VALUES (92000000, 1, ?, ?, 1, 3, 100, ?)");
  rec.run(0, 1, JSON.stringify({ Ingredients: { 0: { item: 10, count: 5 } } })); rec.run(1, 11, JSON.stringify({ Ingredients: { 0: { item: 1, count: 2 } } }));
  const potion = obtainOf(db, { game_id: 2000000, name: "Red Potion", meowdb_id: 7 }, DATA);
  assert.deepEqual(potion.npc_shops.map((s) => [s.npc, s.price]), [["Harry", 7500], ["LucyGrocer", 50]]);
  assert.equal(potion.drops[0].monster, "Fire Boar");
  assert.deepEqual(potion.quests, [{ quest_id: 1, quest: "Help Heena", count: 3, phase: "reward" }]);
  const ingot = obtainOf(db, { game_id: 1, name: "Bronze Ingot", meowdb_id: null }, DATA);
  assert.equal(ingot.craft.makes.length, 1);
  assert.equal(ingot.craft.used_in[0].product, "Bronze Bar");
});
