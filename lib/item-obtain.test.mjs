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
  writeFileSync(join(DATA, "reference", "crafting.json"), JSON.stringify({ recipes: [{ name: "Bronze Ingot", discipline: "Smithing", level: 1, ingredients: [{ name: "Bronze Ore", qty: 5 }], cost: 100 }, { name: "Bronze Bar", ingredients: [{ name: "Bronze Ingot", qty: 2 }] }] }));
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE cards (item_id INTEGER PRIMARY KEY, json TEXT); CREATE TABLE game_quests (id INTEGER PRIMARY KEY, name TEXT, json TEXT); CREATE TABLE game_quest_items (quest_id INTEGER, phase TEXT, seq INTEGER, item_id INTEGER, count INTEGER)");
  db.prepare("INSERT INTO cards VALUES (7, ?)").run(JSON.stringify({ buy: [{ npc_id: 508, npc: "Harry", map: "Perion", price: 7500, active: true }], drops: [{ monster_id: 30, monster: "Fire Boar", one_in: 100, active: true }] }));
  db.prepare("INSERT INTO game_quests VALUES (1, 'Help Heena', ?)").run(JSON.stringify({ rewards: { items: [{ id: 2000000, count: -3 }] } }));
  db.prepare("INSERT INTO game_quests VALUES (2, 'Gather', '{}')").run();   // a quest that only takes the item: no row
  db.prepare("INSERT INTO game_quest_items VALUES (1, 'reward', 0, 2000000, 3)").run();
  const potion = obtainOf(db, { game_id: 2000000, name: "Red Potion", meowdb_id: 7 }, DATA);
  assert.deepEqual(potion.npc_shops.map((s) => [s.npc, s.price]), [["Harry", 7500], ["LucyGrocer", 50]]);
  assert.equal(potion.drops[0].monster, "Fire Boar");
  assert.deepEqual(potion.quests, [{ quest_id: 1, quest: "Help Heena", count: 3, phase: "reward" }]);
  const ingot = obtainOf(db, { game_id: 1, name: "Bronze Ingot", meowdb_id: null }, DATA);
  assert.equal(ingot.craft.makes.length, 1);
  assert.equal(ingot.craft.used_in[0].product, "Bronze Bar");
});
