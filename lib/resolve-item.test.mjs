// C4: canonical item identity. In-memory databases built from ALL_MIGRATIONS and fixtures only; no live data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, existsSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_MIGRATIONS, openDb } from "./db.mjs";
import { GAME_SQL } from "./game-import.mjs";
import { ITEM_IDS_SQL } from "./game-ids.mjs";
import { fixGameIds } from "./game-ids.mjs";
import { stripSourceMarker, cardGender, loadIdentityInputs, planIdentity, applyIdentity, refreshIdentity, canonIdOf, itemOfCanon, itemOfSource, identityOf, unresolvedQueue, genderHint } from "./resolve-item.mjs";

function build() {
  const db = new DatabaseSync(":memory:");
  for (const m of ALL_MIGRATIONS) db.exec(m.sql);
  db.exec(GAME_SQL); db.exec(ITEM_IDS_SQL);
  return db;
}
const game = (db, id, name, extra = {}) => db.prepare("INSERT INTO game_items (game_id, name, kind, cash, gender, req_level, json) VALUES (?, ?, 'Eqp', ?, ?, ?, '{}')").run(id, name, extra.cash ? 1 : 0, extra.gender ?? "any", extra.level ?? null);
const item = (db, id, name, extra = {}) => db.prepare("INSERT INTO items (id, name, category, favorite, source, updated_at, game_id, meowdb_id, site_category, level) VALUES (?, ?, 'Other', 0, ?, 'x', ?, ?, ?, ?)").run(id, name, extra.source ?? "cozy.markets", extra.game_id ?? null, extra.meowdb_id ?? null, extra.site ?? null, extra.level ?? null);
const canon = (db, id) => db.prepare("SELECT canon_id, state, how, reason FROM item_canon WHERE item_id = ?").get(id);

test("an item that holds a game id keeps it; the same name elsewhere does not steal it", () => {
  const db = build();
  game(db, 1002000, "Brown Skullcap"); item(db, 5, "Brown Skullcap", { game_id: 1002000 }); item(db, 6, "Brown Skullcap", { source: "meowdb.com" });
  applyIdentity(db, planIdentity(db));
  assert.equal(canon(db, 5).canon_id, 1002000);
  assert.equal(canon(db, 6).state, "ambiguous");
  assert.match(canon(db, 6).reason, /already held by item 5/);
  assert.equal(canon(db, 6).canon_id, null);
});

test("a name that spells exactly one game item resolves; curly quotes and alias keys count", () => {
  const db = build();
  game(db, 2000000, "Maple's Pot"); game(db, 2000001, "White Bandage");
  item(db, 10, "Maple’s Pot"); item(db, 11, "White Bandage (Alt)");
  const p = planIdentity(db);
  applyIdentity(db, p);
  assert.equal(canon(db, 10).canon_id, 2000000);
  assert.equal(canon(db, 11).canon_id, 2000001);
  assert.equal(canon(db, 11).how, "game name (alias key)");
  // the game's spelling is remembered as an alias, the hub's own name is not changed
  assert.equal(db.prepare("SELECT name FROM items WHERE id = 11").get().name, "White Bandage (Alt)");
});

test("male/female twins stay ambiguous with both candidates; a gender word or the owner decides", () => {
  const db = build();
  game(db, 1040010, "Red Cloth Vest", { gender: "male" }); game(db, 1041011, "Red Cloth Vest", { gender: "female" });
  item(db, 20, "Red Cloth Vest"); item(db, 21, "Red Cloth Vest (Female)"); item(db, 22, "Red Cloth Vest", { source: "meowdb.com" });
  let p = planIdentity(db);
  assert.equal(p.canon.find((c) => c.item_id === 20).state, "ambiguous");
  assert.deepEqual(p.canon.find((c) => c.item_id === 20).candidates, [1040010, 1041011]);
  assert.match(p.canon.find((c) => c.item_id === 20).reason, /male\/female/);
  assert.equal(p.report.male_female_ambiguous.length, 2);   // 20 and 22 (21 says female)
  const c21 = p.canon.find((c) => c.item_id === 21);
  assert.equal(c21.canon_id, 1041011); assert.equal(c21.how, "gender in the name");
  // the owner's correction wins, and is recorded as such
  p = planIdentity(db, { overrides: { 20: 1040010 } });
  const c20 = p.canon.find((c) => c.item_id === 20);
  assert.equal(c20.canon_id, 1040010); assert.equal(c20.how, "owner correction");
  assert.equal(p.lineage.find((l) => l.item_id === 20 && l.field === "game_id").source, "owner");
  // 22 still cannot take 1040010 (item 20 holds it): it stays ambiguous, never double-claimed
  assert.equal(p.canon.find((c) => c.item_id === 22).state, "ambiguous");
});

test("no twin inference: a twin whose partner holds its game id stays ambiguous (no gender parameter, nothing is made up)", () => {
  const db = build();
  game(db, 1040033, "Green Bennis Chainmail", { gender: "male" }); game(db, 1041040, "Green Bennis Chainmail", { gender: "female" });
  item(db, 1003, "Green Bennis Chainmail", { game_id: 1040033 }); item(db, 1013, "Green Bennis Chainmail");
  const c = planIdentity(db).canon.find((r) => r.item_id === 1013);
  assert.equal(c.state, "ambiguous"); assert.equal(c.canon_id, null);
  assert.match(c.reason, /no gender parameter on the hub item/);
});

test("source rule: a meowdb card that lists Male or Female gives the gender; Male + Female narrows nothing", () => {
  assert.equal(cardGender(["Male", "Tradeable once"]), "male");
  assert.equal(cardGender(["Female"]), "female");
  assert.equal(cardGender(["Male + Female"]), null);
  assert.equal(cardGender([]), null);
  const db = build();
  game(db, 1040010, "Red Cloth Vest", { gender: "male" }); game(db, 1041011, "Red Cloth Vest", { gender: "female" });
  item(db, 20, "Red Cloth Vest", { meowdb_id: 700 }); item(db, 21, "Red Cloth Vest", { meowdb_id: 701 });
  const card = (id, tags) => db.prepare("INSERT INTO cards (item_id, captured_at, json) VALUES (?, 'x', ?)").run(id, JSON.stringify({ tags }));
  card(700, ["Female"]); card(701, ["Male + Female"]);
  const p = planIdentity(db);
  const c20 = p.canon.find((c) => c.item_id === 20);
  assert.equal(c20.canon_id, 1041011); assert.equal(c20.how, "gender on the meowdb card");
  assert.equal(p.canon.find((c) => c.item_id === 21).state, "ambiguous");
});

test("owner relink: the wrongly held game id moves to the right item, the wrong link is removed, nothing is deleted (migration + refresh path)", () => {
  const dir = mkdtempSync(join(tmpdir(), "relink-"));
  const f = join(dir, "msclassic.db");
  const old = new DatabaseSync(f);
  old.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name !== "m24-item-identity")) { old.exec(m.sql); old.prepare("INSERT INTO schema_migrations VALUES (?, 'x')").run(m.name); }
  old.exec(GAME_SQL);
  const g = old.prepare("INSERT INTO game_items (game_id, name, kind, cash, gender, json) VALUES (?, ?, 'Eqp', 1, 'any', '{}')");
  g.run(1027096, "Blazing Eyes"); g.run(1027061, "Black Shades");
  const it = old.prepare("INSERT INTO items (id, name, category, favorite, source, updated_at, game_id) VALUES (?, ?, 'Other', 0, 'cozy.markets', 'x', ?)");
  it.run(3919, "Blazing Eyes", null); it.run(3945, "Black Shades (Alt)", 1027096); it.run(3925, "Black Shades", 1027061);
  old.close();
  const db = openDb(f);
  // before the owner's file: the wrong holder keeps the id (first holder), the right item is ambiguous
  assert.equal(canon(db, 3919).state, "ambiguous");
  const inputs = { relinks: { 3919: { game_id: 1027096, reason: null }, 3945: { game_id: null, reason: "owner: wrong link removed" } } };
  const fix = fixGameIds(db, { relinks: inputs.relinks });
  assert.equal(db.prepare("SELECT game_id FROM items WHERE id = 3919").get().game_id, 1027096);
  assert.equal(db.prepare("SELECT game_id FROM items WHERE id = 3945").get().game_id, null);
  assert.ok(fix.set >= 1);
  const plan = planIdentity(db, inputs); applyIdentity(db, plan);
  assert.equal(canon(db, 3919).canon_id, 1027096); assert.equal(canon(db, 3919).how, "owner relink");
  assert.equal(canon(db, 3945).state, "unresolved"); assert.equal(canon(db, 3945).reason, "owner: wrong link removed");
  assert.equal(canon(db, 3925).canon_id, 1027061);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM items").get().n, 3);   // no item deleted
  db.close();
});

test("loadIdentityInputs reads _relink (id, null, or { game_id, reason }); the old flat map still works", () => {
  const dir = mkdtempSync(join(tmpdir(), "relink-"));
  mkdirSync(join(dir, "knowledge"));
  writeFileSync(join(dir, "knowledge", "item-identity.json"), JSON.stringify({ 5: 100, _relink: { 3919: 1027096, 3945: null, 948: { game_id: null, reason: "no gender parameter on the hub item" }, x: 1 } }));
  const r = loadIdentityInputs(dir);
  assert.deepEqual(r.overrides, { 5: 100 });
  assert.deepEqual(r.relinks, { 3919: { game_id: 1027096, reason: null }, 3945: { game_id: null, reason: null }, 948: { game_id: null, reason: "no gender parameter on the hub item" } });
});

test("source rule cozy.markets: the (Test) marker and 'for Transformation' are read away; the name on the item stays", () => {
  assert.deepEqual(stripSourceMarker("Blue Line Tanktop (Test)", "cozy.markets"), { name: "Blue Line Tanktop", marker: true });
  assert.deepEqual(stripSourceMarker("Red Silky Boots for Transformation", "cozy.markets"), { name: "Red Silky Boots", marker: true });
  assert.deepEqual(stripSourceMarker("Old Boots (Test)", "meowdb.com"), { name: "Old Boots (Test)", marker: false });
  const db = build();
  game(db, 1047064, "Blue Line Tank Top"); game(db, 1072092, "Red Silky Boots"); game(db, 1007122, "Yellow Bridal Veil");
  game(db, 1007109, "Mesoranger Black Helmet"); game(db, 1007119, "Mesoranger Black Helmet"); game(db, 1057038, "Blue Celebration Hanbok");
  item(db, 2252, "Blue Line Tank Top", { game_id: 1047064 }); item(db, 1587, "Blue Line Tanktop (Test)");
  item(db, 1399, "Red Silky Boots", { game_id: 1072092 }); item(db, 4775, "Red Silky Boots for Transformation");
  item(db, 1691, "Yellow Bride's Veil (Test)");
  item(db, 2179, "Mesoranger Black Helmet", { game_id: 1007109 }); item(db, 1007119, "Mesoranger Black Helmet", { game_id: 1007119 }); item(db, 1679, "Mesoranger Black Helmet (Test)");
  item(db, 2321, "Blue Celebration Hanbok (Test)", { game_id: 1057038 }); item(db, 1933, "Blue Celeberation Hanbok (Test)");
  item(db, 5000, "Unknown Thing (Test)");
  const p = planIdentity(db); applyIdentity(db, p);
  assert.equal(canon(db, 1587).state, "resolved"); assert.equal(canon(db, 1587).canon_id, null); assert.match(canon(db, 1587).how, /alias of item 2252/);
  assert.equal(itemOfSource(db, "cozy.markets", "1587"), 2252);
  assert.equal(itemOfSource(db, "cozy.markets", "4775"), 1399);
  assert.equal(itemOfSource(db, "cozy.markets", "1933"), 2321);
  assert.equal(canon(db, 1691).canon_id, 1007122); assert.match(canon(db, 1691).how, /marker stripped/);   // nobody held it: the normal item gets the id
  assert.equal(canon(db, 1679).state, "ambiguous"); assert.match(canon(db, 1679).reason, /no parameter on the hub item tells which/);
  assert.equal(canon(db, 5000).state, "unresolved");
  assert.equal(db.prepare("SELECT name FROM items WHERE id = 1587").get().name, "Blue Line Tanktop (Test)");   // nothing renamed or deleted
  assert.ok(db.prepare("SELECT 1 FROM item_aliases WHERE item_id = 2252 AND alias = 'Blue Line Tanktop'").get());
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM items").get().n, 11);
});

test("an owner correction to a game id the client does not have is ignored", () => {
  const db = build();
  game(db, 1, "A"); item(db, 30, "Nameless thing");
  const p = planIdentity(db, { overrides: { 30: 999 } });
  assert.equal(p.canon[0].state, "unresolved");
});

test("items without any game id are kept as unresolved, with the reason, and listed in the queue", () => {
  const db = build();
  game(db, 1, "Known"); item(db, 40, "Known"); item(db, 41, "Seen only on a market site");
  applyIdentity(db, planIdentity(db));
  assert.equal(canon(db, 41).state, "unresolved");
  assert.equal(canon(db, 41).canon_id, null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM items").get().n, 2);   // nothing deleted
  const q = unresolvedQueue(db);
  assert.deepEqual(q.map((r) => r.item_id), [41]);
});

test("unavailable items (never priced, GM only) still get their game id: identity does not depend on availability", () => {
  const db = build();
  game(db, 1302999, "GM Test Sword"); item(db, 1302999, "GM Test Sword", { source: "game", game_id: 1302999 });
  applyIdentity(db, planIdentity(db));
  assert.equal(canon(db, 1302999).canon_id, 1302999);
});

test("sites that disagree on the game id are ambiguous, not guessed; one site id resolves", () => {
  const db = build();
  game(db, 11, "One"); game(db, 12, "Two");
  item(db, 50, "Renamed on one site"); item(db, 51, "Other renamed");
  db.prepare("INSERT INTO item_ids (item_id, site, site_id, name, checked_at) VALUES (50, 'meso.watch', '11', 'x', 'x'), (50, 'classicrank', '12', 'x', 'x'), (51, 'kerning.gg', '12', 'x', 'x')").run();
  const p = planIdentity(db);
  assert.equal(p.canon.find((c) => c.item_id === 50).state, "ambiguous");
  assert.equal(p.canon.find((c) => c.item_id === 51).canon_id, 12);
});

test("all six sources land on one id, with source rows and lineage", () => {
  const db = build();
  game(db, 1002000, "Brown Skullcap");
  db.prepare("INSERT INTO game_scrolls (game_id, name, json) VALUES (2040000, 'Scroll', '{}')").run();
  game(db, 2040000, "Scroll");
  item(db, 77, "Brown Skullcap", { game_id: 1002000, meowdb_id: 4242 });
  item(db, 2040000, "Scroll", { source: "game", game_id: 2040000 });
  db.prepare("INSERT INTO item_ids (item_id, site, site_id, name, checked_at) VALUES (77, 'meso.watch', '1002000', 'Brown Skullcap', 'x')").run();
  const nx = [{ name: "Brown Skullcap", code: "01002000" }, { name: "Scroll", code: null }, { name: "Not in hub", code: "09999999" }];
  const p = planIdentity(db, { nx });
  applyIdentity(db, p);
  const src = Object.fromEntries(db.prepare("SELECT source, source_id FROM item_sources WHERE item_id = 77").all().map((r) => [r.source, r.source_id]));
  assert.deepEqual(src, { "cozy.markets": "77", "meowdb.com": "4242", game: "1002000", "meso.watch": "1002000", "nx-catalog": "01002000" });
  assert.equal(itemOfSource(db, "meowdb.com", 4242), 77);
  assert.equal(itemOfSource(db, "scroll-lab", 2040000), 2040000);
  assert.equal(itemOfCanon(db, 1002000), 77);
  assert.equal(canonIdOf(db, 77), 1002000);
  assert.equal(p.report.nx_unmatched_total, 1);
  const id = identityOf(db, 77);
  assert.equal(id.state, "resolved");
  assert.ok(id.lineage.some((l) => l.field === "game_id" && l.source === "game client"));
});

test("the same source id pointing at two items is reported and the first keeps it", () => {
  const db = build();
  game(db, 1, "A"); item(db, 60, "A", { game_id: 1, meowdb_id: 9 }); item(db, 61, "B", { meowdb_id: 9 });
  const p = planIdentity(db);
  assert.equal(p.report.source_conflicts_total, 1);
  assert.equal(p.sources.find((s) => s.source === "meowdb.com").item_id, 60);
});

test("a rerun gives the same rows (idempotent) and items are never written", () => {
  const db = build();
  game(db, 1, "A"); item(db, 70, "A"); item(db, 71, "Z");
  const before = JSON.stringify(db.prepare("SELECT * FROM items ORDER BY id").all());
  refreshIdentity(db, null, { now: "t" });
  const a = JSON.stringify(db.prepare("SELECT item_id, canon_id, state, how FROM item_canon ORDER BY item_id").all());
  const b = refreshIdentity(db, null, { now: "t" });
  assert.equal(JSON.stringify(db.prepare("SELECT item_id, canon_id, state, how FROM item_canon ORDER BY item_id").all()), a);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM items ORDER BY id").all()), before);
  assert.equal(b.report.writes_to_items, 0);
});

test("dry run (planIdentity) writes nothing", () => {
  const db = build();
  game(db, 1, "A"); item(db, 70, "A");
  planIdentity(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_canon").get().n, 0);
});

test("genderHint reads words and (M)/(F) only when exactly one gender is named", () => {
  assert.equal(genderHint("Vest (Female)"), "female");
  assert.equal(genderHint("Vest (M)"), "male");
  assert.equal(genderHint("Vest"), null);
  assert.equal(genderHint("Vest male", "Vest female"), null);
});

test("migration m24 on an existing database: backup first, recorded, items untouched; a new database takes none", () => {
  const dir = mkdtempSync(join(tmpdir(), "canon-"));
  const f = join(dir, "msclassic.db");
  // an existing database: every migration but m24 applied, with an item and a game item
  const old = new DatabaseSync(f);
  old.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name !== "m24-item-identity")) { old.exec(m.sql); old.prepare("INSERT INTO schema_migrations VALUES (?, 'x')").run(m.name); }
  old.exec(GAME_SQL);
  old.prepare("INSERT INTO game_items (game_id, name, kind, cash, gender, json) VALUES (1, 'A', 'Eqp', 0, 'any', '{}')").run();
  old.prepare("INSERT INTO items (id, name, category, favorite, updated_at) VALUES (9, 'A', 'Other', 0, 'x')").run();
  old.close();
  const db = openDb(f);
  const bk = db.prepare("SELECT name, file, bytes FROM migration_backups").get();
  assert.equal(bk.name, "m24-item-identity"); assert.ok(existsSync(bk.file)); assert.ok(bk.bytes > 0);
  assert.equal(db.prepare("SELECT canon_id FROM item_canon WHERE item_id = 9").get().canon_id, 1);
  // the backup is the state before: no identity tables in it
  const copy = new DatabaseSync(bk.file, { readOnly: true });
  assert.equal(copy.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'item_canon'").get().n, 0);
  copy.close(); db.close();
  const fresh = join(mkdtempSync(join(tmpdir(), "canon-")), "n.db");
  openDb(fresh).close();
  assert.equal(existsSync(join(fresh, "..", "backups")) ? readdirSync(join(fresh, "..", "backups")).length : 0, 0);
});
