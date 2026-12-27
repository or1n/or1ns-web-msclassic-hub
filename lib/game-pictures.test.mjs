import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { crateIndexWithPictures, fillFromGame, splitShopTitle, jobName, gameNpcPrice } from "./game-pictures.mjs";
import { questRewardRows } from "./quest-rewards.mjs";
import { mobFilters } from "./mob-filters.mjs";

function db() {
  const d = new DatabaseSync(":memory:");
  d.exec(`CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, req_level INTEGER, has_icon INTEGER);
    CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, game_id INTEGER, icon_url TEXT);
    CREATE TABLE game_npcs (id INTEGER PRIMARY KEY, name TEXT, func TEXT);
    CREATE TABLE game_quests (id INTEGER PRIMARY KEY, name TEXT, start_npc INTEGER, min_level INTEGER);
    CREATE TABLE game_quest_items (quest_id INTEGER, phase TEXT, seq INTEGER, item_id INTEGER, count INTEGER);
    INSERT INTO game_items VALUES (1002000, 'Blue Cap', 10, 1), (5222000, 'Mystery Fashion Crate', NULL, 1);
    INSERT INTO items VALUES (7, 'Blue Cap', 1002000, NULL);
    INSERT INTO game_npcs VALUES (1, 'Sam', NULL), (2, 'Sam', 'Armor Seller'), (3, 'Ben', 'City Scroll Shop');
    INSERT INTO game_quests VALUES (9, 'A cap', 3, NULL);
    INSERT INTO game_quest_items VALUES (9, 'reward', 0, 1002000, 1);
    ALTER TABLE game_items ADD COLUMN req_job INTEGER; ALTER TABLE game_items ADD COLUMN price INTEGER;`);
  return d;
}

test("a glued shop title is split into the NPC and the role", () => {
  const npcs = [{ id: 2, name: "Sam", func: "Armor Seller" }, { id: 3, name: "Ben", func: "City Scroll Shop" }];
  assert.deepEqual(splitShopTitle("SamArmor Seller", npcs), { npc: "Sam", role: "Armor Seller", npc_id: 2 });
  assert.deepEqual(splitShopTitle("BenCity Scroll Shop", npcs), { npc: "Ben", role: "City Scroll Shop", npc_id: 3 });
  assert.deepEqual(splitShopTitle("Don HwangArmor Seller", npcs), { npc: "Don Hwang", role: "Armor Seller", npc_id: null });
  assert.deepEqual(splitShopTitle("Nobody", npcs), { npc: "Nobody", role: null, npc_id: null });
});

test("crates and their items get the game's pictures, and missing levels and pictures are filled at read time", () => {
  const d = db();
  const out = crateIndexWithPictures(d, { crates: [{ crate: "Mystery Fashion Crate", items: [{ name: "Blue Cap" }] }], items: [{ name: "Blue Cap" }, { name: "Unknown" }] });
  assert.equal(out.crates[0].icon_url, "/data/icons/game/5222000.png");
  assert.equal(out.crates[0].items[0].icon_url, "/data/icons/game/1002000.png");
  assert.equal(out.items[1].icon_url, null);
  assert.deepEqual(fillFromGame(d, [{ id: 7, level: null, icon_url: null }])[0], { id: 7, level: 10, icon_url: "/data/icons/game/1002000.png" });
});

test("a quest's reward is listed with the quest and its NPC", () => {
  const [r] = questRewardRows(db());
  assert.deepEqual([r.item, r.quest, r.quest_id, r.npc, r.phase, r.hub_id], ["Blue Cap", "A cap", 9, "Ben", "reward", 7]);
});

test("monster filters bind every value and fall back to the level order", () => {
  const f = mobFilters(new URLSearchParams("level_min=10&level_max=x&boss=1&undead=maybe&weak=F&town=5&sort=drop"));
  assert.deepEqual(f.args, [10, 1, "%F3%", 5]);
  assert.equal(f.order, "level, name");
});

test("game text markup becomes names", async () => {
  const { plainGameText } = await import("./game-text.mjs");
  const d = db();
  assert.equal(plainGameText(d, "Take it to #b#p3##k, then rest."), "Take it to Ben, then rest.");
});

test("job, ammo level and NPC price come from the game's table without writing", () => {
  assert.deepEqual([jobName(0), jobName(1), jobName(9), jobName(64)], ["Any", "Warrior", "Warrior/Thief", undefined]);
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE game_items (game_id INTEGER, name TEXT, req_level INTEGER, req_job INTEGER, price INTEGER, has_icon INTEGER); CREATE TABLE items (id INTEGER, game_id INTEGER, name TEXT, icon_url TEXT); CREATE TABLE game_npcs (id INTEGER, name TEXT, func TEXT)");
  d.exec("INSERT INTO game_items VALUES (1302000,'Sword',0,1,25,0), (2070000,'Subi',10,0,0,0)");
  const [sword, subi] = fillFromGame(d, [{ id: 1, game_id: 1302000, job: null, level: null }, { id: 2, game_id: 2070000, job: null, level: null }]);
  assert.deepEqual([sword.job, sword.level, subi.job, subi.level], ["Warrior", 0, null, 10]);
  assert.equal(gameNpcPrice(d, { game_id: 1302000 }), 25);
  assert.equal(gameNpcPrice(d, { game_id: 2070000 }), null);
});
