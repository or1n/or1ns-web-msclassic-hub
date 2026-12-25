// Game data import, the game id leading (duplicates merged, missing items made, guards), the DTOs and the stat range rule check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { importGame, importGameIfNewer, gameMeta, EXTRA_CATEGORIES } from "./game-import.mjs";
import { mergeDuplicateGameIds, createMissingItems, linkItemStats, installItemGuards, resolveItem, stdStat, linkGame, ID_OFFSET } from "./game-link.mjs";
import { fixGameIds } from "./game-ids.mjs";
import { gameItemDetailDto, mobDetailDto, scrollDto, jobNames, metaDto } from "./game-dto.mjs";
import { placeValue, compareRange, rangeCheck } from "./range-check.mjs";
import { itemRecord } from "./item-record.mjs";

const NOW = "2026-12-13T00:00:00Z";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "game-"));
  const g = join(dir, "game"); mkdirSync(g);
  const w = (n, v) => writeFileSync(join(g, n + ".json"), JSON.stringify(v));
  w("summary", { generated: "2026-12-13T04:54:15.764Z", version: 779, problems: ["Etc/SetItemInfo.img: empty"], notes: [] });
  w("items", [
    { id: 1472030, name: "Black Scarab", kind: "Eqp", slot: "Weapon", slots: 7, price: 26500, cash: false, gender: "any", req: { level: 70, job: 8, str: 0, dex: 70, int: 0, luk: 145, fame: 0 },
      stats: { incWAT: 47, incCRT: 2 }, statRange: { incWAT: { base: 47, min: 42, max: 52, average: 47, spread: 5 } } },
    { id: 1302020, name: "Bamboo Sword", kind: "Eqp", slots: 7, cash: false, req: { level: 45, job: 0 }, stats: { incWAT: 10 } },
    { id: 3000069, name: "Zelya’s Bronze Statue", kind: "Ins", cash: false, req: {}, stats: {} },
    { id: 1040010, name: "Red Cloth Vest", kind: "Eqp", cash: false, req: {}, stats: {} },
    { id: 1041011, name: "Red Cloth Vest", kind: "Eqp", cash: false, req: {}, stats: {} },
    { id: 2000000, name: "Red Potion", kind: "Consume", cash: false, req: {}, stats: {}, spec: { hp: 100 } },
    { id: 5000, name: "", kind: "Special", cash: false, req: {}, stats: {} },
  ]);
  w("scrolls", [{ id: 2040000, name: "Hat Accuracy Scroll: Lesser", desc: "x", success: 100, destroy: 0, stats: { incACC: 1 }, target: { category: 100, name: "Hat" }, price: 1 }]);
  w("mobs", [{ id: 100100, name: "Snail", level: 1, hp: 8, mp: 0, exp: 3, pad: 12, boss: false, undead: false, maps: [1], elemAttr: "" }]);
  w("npcs", [{ id: 1, name: "Heena", func: "", lines: { n0: "Hi" }, maps: [1] }]);
  w("quests", [{ id: 1000, name: "Mirror", startNpc: 1, endNpc: 1, requirements: { start: { lvmin: 1 }, end: { mob: { 0: { id: 100100, count: 3 } } } }, rewards: { exp: 2, items: [{ id: 2000000, count: 1 }] } }]);
  w("skills", [{ id: 4001344, job: 400, jobBook: "Thief", name: "Lucky Seven", maxLevel: 20, levels: { 1: { mpCon: 8 } } }]);
  w("maps", [{ id: 1, name: "West Entrance", street: "Maple Road", info: { town: 1, returnMap: 1 }, mobs: [{ id: 100100, count: 3 }], npcs: [1], portals: [{ name: "in00", toMap: 1 }, { name: "sp", toMap: 999999999 }] }]);
  w("extras", { "Etc/MakeCharInfo": { a: 1 } });
  const db = openDb(join(dir, "t.db"));
  return { dir, g, db, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("import fills every game table and game_meta; a second import only when the files are newer", () => {
  const f = fixture();
  try {
    const c = importGame(f.db, f.g, { now: NOW });
    assert.deepEqual([c.items, c.scrolls, c.mobs, c.npcs, c.quests, c.skills, c.maps, c.extras, c.nameless], [7, 1, 1, 1, 1, 1, 1, 1, 1]);
    const m = gameMeta(f.db);
    assert.equal(m.client_version, "779");
    assert.equal(m.extracted_at, "2026-12-13T04:54:15.764Z");
    assert.match(m.method, /WzComparerR2/);
    assert.equal(m.counts.items, 7);
    assert.equal(importGameIfNewer(f.db, f.g), null);   // nothing changed
    const r = f.db.prepare("SELECT req_luk, slots, gender FROM game_items WHERE game_id = 1472030").get();
    assert.deepEqual({ ...r }, { req_luk: 145, slots: 7, gender: "any" });
  } finally { f.done(); }
});

test("duplicate game ids with exactly the game's name merge into one item; shared game names are skipped, not guessed", () => {
  const f = fixture();
  try {
    importGame(f.db, f.g, { now: NOW });
    const ins = f.db.prepare("INSERT INTO items (id, name, category, game_id, source, updated_at) VALUES (?, ?, 'Other', ?, ?, ?)");
    ins.run(5584, "Bamboo Sword", 1302020, "meowdb.com", NOW);
    ins.run(1302020, "Bamboo Sword", 1302020, "cozy.markets", NOW);
    ins.run(5639, "Zelya's Bronze Statue", 3000069, "meowdb.com", NOW);
    ins.run(3000069, "Zelya’s Bronze Statue", null, "cozy.markets", NOW);   // a twin whose game id was already cleared
    ins.run(948, "Red Cloth Vest", null, "cozy.markets", NOW);
    f.db.prepare("INSERT INTO sales (item_id, sold_at, price, qty, captured_at, sig) VALUES (1302020, ?, 5, 1, ?, 's1')").run(NOW, NOW);
    const m = mergeDuplicateGameIds(f.db);
    assert.equal(m.merged.length, 2);
    assert.deepEqual(m.ambiguous, []);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM items WHERE game_id = 1302020").get().n, 1);
    assert.equal(f.db.prepare("SELECT item_id FROM sales WHERE sig = 's1'").get().item_id, 5584);   // the sale followed
    assert.equal(f.db.prepare("SELECT name FROM items WHERE id = 5639").get().name, "Zelya’s Bronze Statue");   // the game's spelling
    assert.equal(f.db.prepare("SELECT game_id FROM items WHERE id = 5639").get().game_id, 3000069);
    const c = createMissingItems(f.db, { now: NOW });
    assert.deepEqual(c.skipped.map((s) => s.game_id).sort(), [1040010, 1041011]);   // two game items named like hub item 948
    assert.equal(f.db.prepare("SELECT game_id FROM items WHERE id = 948").get().game_id, null);
    assert.equal(f.db.prepare("SELECT id FROM items WHERE game_id = 2000000").get().id, 2000000);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM items WHERE game_id = 5000").get().n, 0);   // an unnamed game row is not an item
    const fx = fixGameIds(f.db, { now: NOW });
    assert.equal(fx.conflicts, 0);
    assert.equal(f.db.prepare("SELECT game_id FROM items WHERE id = 2000000").get().game_id, 2000000);   // kept: a game client record
  } finally { f.done(); }
});

test("a game id taken as a hub id by another item gets the offset id", () => {
  const f = fixture();
  try {
    importGame(f.db, f.g, { now: NOW });
    f.db.prepare("INSERT INTO game_items (game_id, name, kind, cash, json) VALUES (6000, 'Named game item', 'Etc', 0, '{}')").run();
    f.db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (6000, 'Some cozy item', 'Other', ?)").run(NOW);
    const c = createMissingItems(f.db, { now: NOW });
    assert.equal(c.offset, 1);
    assert.equal(f.db.prepare("SELECT id FROM items WHERE game_id = 6000").get().id, ID_OFFSET + 6000);
  } finally { f.done(); }
});

test("guards: one item per game id, no sale for a missing item; resolveItem finds the one record", () => {
  const f = fixture();
  try {
    importGame(f.db, f.g, { now: NOW });
    f.db.prepare("INSERT INTO items (id, name, category, game_id, meowdb_id, updated_at) VALUES (900, 'Black Scarab', 'Claw', 1472030, 900, ?)").run(NOW);
    const r = linkGame(f.db, { fixGameIds, now: NOW });
    assert.equal(r.guards.unique, true);
    assert.throws(() => f.db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (901, 'x', 'Other', 1472030, ?)").run(NOW), /UNIQUE/);
    assert.throws(() => f.db.prepare("INSERT INTO sales (item_id, sold_at, price, qty, captured_at, sig) VALUES (424242, ?, 5, 1, ?, 'x')").run(NOW, NOW), /no item/);
    assert.equal(resolveItem(f.db, { game: 1472030 }), 900);
    assert.equal(resolveItem(f.db, { site: "meso.watch", id: "1472030" }), 900);
    assert.equal(resolveItem(f.db, { site: "meowdb.com", id: 900 }), 900);
    assert.equal(resolveItem(f.db, { site: "kerning.gg", id: 1472030 }), 900);
    assert.equal(resolveItem(f.db, { game: 1 }), null);
    const rec = itemRecord(f.db, { game: 1472030 });
    assert.equal(rec.id, 900);
    assert.equal(rec.req.luk, 145);
    assert.deepEqual(rec.stat_range.watk, { base: 47, min: 42, avg: 47, max: 52, spread: 5 });
    assert.equal(rec.ids.game, "1472030");
    assert.equal(rec.icon, null);   // no icon folder in the test
  } finally { f.done(); }
});

test("item_stats get their item and one name per stat", () => {
  const f = fixture();
  try {
    f.db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (900, 'Black Scarab', 'Claw', ?)").run(NOW);
    const st = f.db.prepare("INSERT INTO item_stats (name_key, name, stat, value, raw, source) VALUES (?, ?, ?, ?, ?, ?)");
    st.run("black scarab", "Black Scarab", "reqDex", 70, "70", "cozy.markets");
    st.run("black scarab", "Black Scarab", "req_dex", 70, "70", "meowdb.com");
    st.run("black scarab", "Black Scarab", "w_atk", 47, "+47", "meowdb.com");
    st.run("nobody", "Nobody", "watk", 1, "1", "cozy.markets");
    const r = linkItemStats(f.db);
    assert.deepEqual(r, { linked: 3, unlinked: 1 });
    assert.deepEqual(f.db.prepare("SELECT DISTINCT std_stat FROM item_stats WHERE item_id = 900 ORDER BY 1").all().map((x) => x.std_stat), ["req_dex", "watk"]);
    assert.equal(stdStat("range_critRate_min"), "range_crit_min");
    assert.equal(stdStat("critDamage"), "crit_dmg");
    assert.equal(stdStat("upgrade_slots"), "slots");
    assert.equal(stdStat("x".repeat(80)), null);
  } finally { f.done(); }
});

test("DTOs pick fields and never pass raw rows", () => {
  const f = fixture();
  try {
    importGame(f.db, f.g, { now: NOW });
    const d = gameItemDetailDto(f.db.prepare("SELECT * FROM game_items WHERE game_id = 1472030").get());
    assert.equal(d.json, undefined);
    assert.equal(d.stats_json, undefined);
    assert.deepEqual(d.req.jobs, ["Thief"]);
    assert.deepEqual(d.stats, { watk: 47, crit: 2 });
    assert.equal(d.stat_range.watk.avg, 47);
    assert.deepEqual(jobNames(0), ["Any"]);
    assert.deepEqual(jobNames(9), ["Warrior", "Thief"]);
    const mob = mobDetailDto(f.db.prepare("SELECT * FROM game_mobs").get());
    assert.equal(mob.attack, 12); assert.equal(mob.json, undefined);
    const s = scrollDto(f.db.prepare("SELECT * FROM game_scrolls").get());
    assert.deepEqual(s.stats, { acc: 1 }); assert.equal(s.target, "Hat");
    const meta = metaDto(gameMeta(f.db));
    assert.match(meta.credit, /Nexon/); assert.equal(meta.client_version, "779");
  } finally { f.done(); }
});

test("stat range rule: d = floor(base / 10) + 1, never below 0; site ranges are classified", () => {
  assert.equal(placeValue(47, 42), "in"); assert.equal(placeValue(47, 52), "in");
  assert.equal(placeValue(47, 41), "below"); assert.equal(placeValue(47, 53), "above");
  assert.equal(placeValue(10, 8), "in");     // d = 2 at base 10 (a plain 10% rule would say 9..11)
  assert.equal(placeValue(1, 0), "in"); assert.equal(placeValue(1, 3), "above");
  assert.equal(compareRange(47, 42, 52), "same");
  assert.equal(compareRange(47, 44, 50), "inside");
  assert.equal(compareRange(47, 0, 70), "wider");
  assert.equal(compareRange(47, 47, 60), "max_high");
  assert.equal(compareRange(47, 30, 50), "min_low");
  const f = fixture();
  try {
    importGame(f.db, f.g, { now: NOW });
    f.db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (900, 'Black Scarab', 'Claw', 1472030, ?)").run(NOW);
    const sale = f.db.prepare("INSERT INTO sales (item_id, sold_at, price, qty, captured_at, sig, stats_json) VALUES (900, ?, 5, 1, ?, ?, ?)");
    sale.run(NOW, NOW, "a", JSON.stringify({ watk: 45, critRate: 2, slots: 7 }));
    sale.run(NOW, NOW, "b", JSON.stringify({ watk: 53, slots: 7 }));      // outside the rule
    sale.run(NOW, NOW, "c", JSON.stringify({ watk: 60, slots: 4 }));      // scrolled: not a clean copy
    linkItemStats(f.db);
    const r = rangeCheck(f.db);
    assert.equal(r.clean_copies.values, 3);
    assert.equal(r.clean_copies.in_range, 2);
    assert.equal(r.clean_copies.above, 1);
  } finally { f.done(); }
});

test("import is idempotent, skips unchanged files, re-imports when the importer version changes, and the NPC quest lookup uses an index", () => {
  const f = fixture();
  try {
    const count = () => ["game_items", "game_quests", "game_maps"].map((t) => f.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
    importGame(f.db, f.g, { now: NOW });
    const first = count();
    importGame(f.db, f.g, { now: NOW });
    assert.deepEqual(count(), first, "the same files twice give the same rows");
    assert.equal(importGameIfNewer(f.db, f.g), null, "same files and same importer: skipped");
    f.db.prepare("UPDATE game_meta SET importer_version = importer_version - 1").run();
    assert.ok(importGameIfNewer(f.db, f.g), "an older importer version re-imports");
    assert.equal(gameMeta(f.db).importer_version > 0, true);
    const plan = f.db.prepare("EXPLAIN QUERY PLAN SELECT id FROM game_quests WHERE start_npc = ? OR end_npc = ? ORDER BY id").all(1, 1).map((r) => r.detail).join(" | ");
    assert.match(plan, /USING (COVERING )?INDEX game_quests_(start|end)_npc/, plan);
  } finally { f.done(); }
});

test("wz-lab extras (footholds, mob attacks, reactors, mounts, morphs, tables, sounds) are additive, upserted and never wipe a partial run", () => {
  const f = fixture();
  const w = (n, v) => writeFileSync(join(f.g, n + ".json"), JSON.stringify(v));
  try {
    w("footholds", [{ mapId: 1, id: 1, x1: 0, y1: 100, x2: 200, y2: 100 }, { mapId: 1, id: 2, x1: 200, y1: 100, x2: 400, y2: 120 }]);
    w("mobAttacks", [{ id: 100100, attacks: [{ index: 0, ratio: 100, attackAfterMs: 300, durationMs: 600, jump: false, range: null }], skills: [], staggerMs: 240, recovery: { hp: 1, mp: 0 }, revivesInto: [] }]);
    w("reactors", [{ id: 1000, states: [{ action: "break" }] }]);
    w("mounts", [{ id: 1902000, info: { name: "Hog" } }]);
    w("morphs", [{ id: 2000, info: { name: "Mushroom" } }]);
    w("tables", { shops: { a: 1 } });
    w("sounds", [{ file: "a.mp3", path: "Sound/Bgm.img/a", durationMs: 1000, bytes: 2000 }]);
    const c = importGame(f.db, f.g, { now: NOW });
    assert.deepEqual([c.footholds, c.mob_attacks, c.reactors, c.mounts, c.morphs, c.tables, c.sounds], [2, 1, 1, 1, 1, 1, 1]);
    const mob = f.db.prepare("SELECT json FROM game_mobs WHERE id = 100100").get();
    const mj = JSON.parse(mob.json);
    assert.equal(mj.name, "Snail", "tools/wz's own fields stay");
    assert.equal(mj.pad, 12, "tools/wz's own fields stay");
    assert.equal(mj.staggerMs, 240, "wz-lab's attack geometry is merged in additively");
    assert.equal(mj.attacks.length, 1);
    assert.deepEqual({ ...f.db.prepare("SELECT x1, y1, x2, y2 FROM game_footholds WHERE map_id = 1 AND fh_id = 1").get() }, { x1: 0, y1: 100, x2: 200, y2: 100 });
    assert.equal(f.db.prepare("SELECT name FROM game_mounts WHERE id = 1902000").get().name, "Hog");
    assert.equal(JSON.parse(f.db.prepare("SELECT json FROM game_tables WHERE name = 'shops'").get().json).a, 1);
    assert.equal(f.db.prepare("SELECT bytes FROM game_sounds WHERE file = 'a.mp3'").get().bytes, 2000);
    // a re-run that changed only footholds.json upserts that one category and leaves the others as they were
    writeFileSync(join(f.g, "footholds.json"), JSON.stringify([{ mapId: 1, id: 1, x1: 5, y1: 100, x2: 200, y2: 100 }]));
    importGame(f.db, f.g, { now: NOW });
    assert.equal(f.db.prepare("SELECT x1 FROM game_footholds WHERE map_id = 1 AND fh_id = 1").get().x1, 5, "re-run upserts the changed row");
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM game_footholds WHERE map_id = 1").get().n, 2, "fh_id 2 from the first run is still there (upsert, not wipe)");
    assert.equal(f.db.prepare("SELECT name FROM game_mounts WHERE id = 1902000").get().name, "Hog", "other extras untouched when their file did not change");
    assert.ok(EXTRA_CATEGORIES.includes("footholds") && EXTRA_CATEGORIES.includes("mobAttacks"));
  } finally { f.done(); }
});

test("missing wz-lab extra files are skipped, never wiping a category that was imported by an earlier, fuller run", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.g, "footholds.json"), JSON.stringify([{ mapId: 1, id: 9, x1: 0, y1: 0, x2: 10, y2: 10 }]));
    importGame(f.db, f.g, { now: NOW });
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM game_footholds").get().n, 1);
    rmSync(join(f.g, "footholds.json"));   // the next wz-lab run did not touch footholds at all
    importGame(f.db, f.g, { now: NOW });
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM game_footholds").get().n, 1, "row from the earlier run is kept, not wiped");
  } finally { f.done(); }
});

test("sounds are keyed by file and path: one file holds many sounds", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { GAME_SQL } = await import("./game-import.mjs");
  const db = new DatabaseSync(":memory:");
  db.exec(GAME_SQL);
  const ins = db.prepare("INSERT INTO game_sounds (file, path, json) VALUES (?, ?, '{}')");
  ins.run("Bgm00.img", "a");
  ins.run("Bgm00.img", "b");
  assert.equal(db.prepare("SELECT count(*) AS n FROM game_sounds").get().n, 2);
  db.close();
});

test("quest items, client recipes, cash shop listings and map spawn figures become lookup tables; a second run adds no rows", () => {
  const f = fixture();
  try {
    const w = (n, v) => writeFileSync(join(f.g, n + ".json"), JSON.stringify(v));
    w("quests", [{ id: 1000, name: "Mirror", rewards: { items: [{ id: 4031000, count: -1 }, { id: 2000000, count: 2, prop: 1, job: 1 }] }, startActions: { item: { 0: { id: 4031000, count: 1 } } } }]);
    w("extras", {
      "Etc/CraftRecipe": { 0: { 1: { 0: { Meso: 100, ProcessTimeMS: 3000, Conditions: { SkillCheck: { SkillID: 92000000, reqSkillLevel: 1 } }, Ingredients: { 0: { item: 4010000, count: 5 } }, Results: { item: 4010100, count: 1, exp: 3 } } } } },
      "Etc/Commodity": { 0: { SN: 110000000, ItemId: 5222001, Count: 1, Price: 3500, Period: 7, OnSale: 1, Gender: 2 } },
    });
    w("mapStats", [{ mapId: 1, mobRate: 0.7, mobCapacity: 10, spawnPoints: 6, mobs: [{ mobId: 100100, count: 6, respawnS: 0 }] }]);
    for (let run = 0; run < 2; run++) {
      const c = importGame(f.db, f.g, { now: NOW });
      assert.deepEqual([c.quest_items, c.recipes, c.recipe_items, c.commodity, c.map_stats], [2, 1, 1, 1, 1]);
    }
    const all = (sql) => f.db.prepare(sql).all().map((r) => ({ ...r }));
    assert.deepEqual(all("SELECT quest_id, phase, item_id, count, job FROM game_quest_items ORDER BY phase"), [{ quest_id: 1000, phase: "reward", item_id: 2000000, count: 2, job: 1 }, { quest_id: 1000, phase: "start", item_id: 4031000, count: 1, job: null }]);
    assert.deepEqual(all("SELECT discipline, level, item_id, meso, exp FROM game_recipes"), [{ discipline: 92000000, level: 1, item_id: 4010100, meso: 100, exp: 3 }]);
    assert.deepEqual(all("SELECT item_id, count FROM game_recipe_items"), [{ item_id: 4010000, count: 5 }]);
    assert.deepEqual(all("SELECT item_id, price, on_sale FROM game_commodity"), [{ item_id: 5222001, price: 3500, on_sale: 1 }]);
    assert.deepEqual(all("SELECT map_id, mob_capacity FROM game_map_stats"), [{ map_id: 1, mob_capacity: 10 }]);
  } finally { f.done(); }
});
