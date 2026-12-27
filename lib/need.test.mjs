import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNeed, buildMarks, needVersion, PAGE, SITES, FRESH_UNTIL } from "./need.mjs";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, usual INTEGER, meowdb_id INTEGER, game_id INTEGER, icon_url TEXT, site_category TEXT, site_sub TEXT);
    CREATE TABLE market_snapshots(id INTEGER PRIMARY KEY, item_id INTEGER, captured_at TEXT);
    CREATE TABLE cards(item_id INTEGER PRIMARY KEY, captured_at TEXT);
    CREATE TABLE game_items(game_id INTEGER PRIMARY KEY, kind TEXT, cash INTEGER);
    CREATE TABLE price_points(id INTEGER PRIMARY KEY, item_id INTEGER, source TEXT, captured_at TEXT);
    CREATE TABLE sales(id INTEGER PRIMARY KEY, item_id INTEGER, sold_at TEXT, sig TEXT);
    CREATE TABLE listings(id INTEGER PRIMARY KEY, item_id INTEGER, listed_at TEXT);
    CREATE TABLE daily_prices(item_id INTEGER, day TEXT, source TEXT);
    CREATE TABLE megaphone_feed(id INTEGER PRIMARY KEY, world TEXT, shouted_at TEXT);
    CREATE TABLE meso_prices(id INTEGER PRIMARY KEY, source TEXT, captured_at TEXT);
    CREATE TABLE mesowatch_market(item_id INTEGER, world TEXT, captured_at TEXT);`);
  const DATA = mkdtempSync(join(tmpdir(), "need-"));
  for (const d of ["icons/game", "icons/meowdb", "nexon/posts"]) mkdirSync(join(DATA, d), { recursive: true });
  return { db, DATA };
}

test("cards: only items without a card are needed; carded ids are skippable", () => {
  const { db, DATA } = fixture();
  db.exec("INSERT INTO items(id,name,usual,meowdb_id,game_id,icon_url) VALUES (1,'A',5,11,NULL,NULL),(2,'B',5,12,NULL,NULL),(3,'C',NULL,NULL,NULL,NULL); INSERT INTO cards VALUES (11,'2026-01-01')");
  const r = buildNeed(db, "meowdb.com", { DATA, ds: "cards" });
  assert.deepEqual(r.need.cards, [[12, 2, "B"]]);
  assert.deepEqual(r.fresh.cards, [11]);
  assert.deepEqual(r.have.cards, [1, "2026-01-01"]);
  assert.equal(r.fresh_until.cards, 3600);
});

test("market data is never skipped: prices and sales have no fresh or need list, only have counts", () => {
  const { db, DATA } = fixture();
  const now = new Date().toISOString();
  db.exec(`INSERT INTO items(id,name,usual) VALUES (1,'A',5),(2,'B',5);
    INSERT INTO price_points VALUES (1,1,'cozy.markets','${now}');
    INSERT INTO market_snapshots VALUES (1,1,'${now}')`);
  for (const site of ["cozy.markets", "meso.watch"]) {
    const r = buildNeed(db, site, { DATA });
    for (const ds of ["prices", "sales"]) { assert.equal(r.fresh[ds], undefined, site + " " + ds); assert.equal(r.need[ds], undefined, site + " " + ds); assert.equal(r.fresh_until[ds], undefined); }
  }
  assert.deepEqual(buildNeed(db, "cozy.markets", { DATA, ds: "prices" }).have.prices, [1, now]);
  for (const ds of ["prices", "sales", "megaphone", "meso", "worn"]) assert.equal(FRESH_UNTIL[ds], undefined, ds);
});

test("marks: newest time per item (cozy hub ids, meso.watch game ids), sale signature, history day, megaphone per world", () => {
  const { db } = fixture();
  db.exec(`INSERT INTO items(id,name,game_id,meowdb_id) VALUES (1,'A',100,11),(2,'B',200,12);
    INSERT INTO price_points VALUES (1,1,'cozy.markets','2026-01-01T00:00:00Z'),(2,1,'cozy.markets','2026-01-02T00:00:00Z'),(3,2,'other','2026-05-05T00:00:00Z');
    INSERT INTO sales VALUES (1,1,'2026-01-01','s1'),(2,1,'2026-01-03','s2'),(3,1,'2026-01-03','s3');
    INSERT INTO listings VALUES (1,1,'2026-02-01'),(2,1,NULL);
    INSERT INTO mesowatch_market VALUES (1,'Windia','2026-03-03');
    INSERT INTO daily_prices VALUES (1,'2026-01-05','meowdb'),(1,'2026-01-09','meowdb'),(1,'2026-01-20','mesowatch');
    INSERT INTO megaphone_feed VALUES (1,'Windia','2026-04-01'),(2,'Windia','2026-04-02'),(3,'Zenith','2026-03-01')`);
  assert.deepEqual(buildMarks(db, "cozy.markets", "prices").marks, [[1, "2026-01-02T00:00:00Z", null]]);
  assert.deepEqual(buildMarks(db, "cozy.markets", "sales").marks, [[1, "2026-01-03", "s3"]]);
  assert.deepEqual(buildMarks(db, "cozy.markets", "listings").marks, [[1, "2026-02-01", null]]);
  assert.deepEqual(buildMarks(db, "meso.watch", "prices").marks, [[100, "2026-03-03", null]]);
  assert.deepEqual(buildMarks(db, "meso.watch", "sales").marks, [[100, "2026-01-03", "s3"]]);
  assert.deepEqual(buildMarks(db, "meowdb.com", "history").marks, [[11, "2026-01-09", null]]);
  assert.deepEqual(buildMarks(db, "meso.watch", "history").marks, [[100, "2026-01-20", null]]);
  assert.deepEqual(buildMarks(db, "kerning.gg", "megaphone").marks, [["Windia", "2026-04-02", null], ["Zenith", "2026-03-01", null]]);
  assert.equal(buildMarks(db, "cozy.markets", "history"), null);
  assert.equal(buildMarks(db, "cozy.markets", "prices", 1).marks.length, 0, "cursor pages by id");
});

test("marks: capped at PAGE with a cursor", () => {
  const { db } = fixture();
  db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2100) INSERT INTO price_points SELECT i, i, 'cozy.markets', '2026-01-01' FROM n");
  const r = buildMarks(db, "cozy.markets", "prices");
  assert.equal(r.marks.length, PAGE); assert.equal(r.more, PAGE);
  assert.equal(buildMarks(db, "cozy.markets", "prices", r.more).marks.length, 100);
});

test("icons: game icon and saved meowdb icon are covered", () => {
  const { db, DATA } = fixture();
  writeFileSync(join(DATA, "icons/game/100.png"), "x"); writeFileSync(join(DATA, "icons/meowdb/3.png"), "x");
  db.exec("INSERT INTO items(id,name,usual,meowdb_id,game_id,icon_url) VALUES (1,'A',NULL,NULL,100,NULL),(2,'B',NULL,NULL,200,NULL),(3,'C',NULL,NULL,NULL,NULL)");
  const r = buildNeed(db, "cozy.markets", { DATA, ds: "icons" });
  assert.deepEqual(r.need.icons, [[2, "200"]]);
});

test("nexon: saved posts are listed as skippable", () => {
  const { db, DATA } = fixture();
  writeFileSync(join(DATA, "nexon/posts/news-7.json"), "{}"); writeFileSync(join(DATA, "nexon/posts/general-post-9.json"), "{}");
  const r = buildNeed(db, "nexon", { DATA });
  assert.deepEqual(r.fresh.posts, [["g", 9], ["n", 7]]);
});

test("paging caps at PAGE and sets a cursor; unknown site is null", () => {
  const { db, DATA } = fixture();
  db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2500) INSERT INTO items(id,name,usual,meowdb_id,game_id,icon_url) SELECT i,'x',NULL,i,NULL,NULL FROM n");
  const r = buildNeed(db, "meowdb.com", { DATA, ds: "cards" });
  assert.equal(r.need.cards.length, PAGE);
  assert.equal(r.more.cards, PAGE);
  const r2 = buildNeed(db, "meowdb.com", { DATA, ds: "cards", after: r.more.cards });
  assert.equal(r2.need.cards.length, 500);
  assert.equal(buildNeed(db, "nope", { DATA }), null);
  for (const s of SITES) assert.ok(buildNeed(db, s, { DATA }));
  assert.match(needVersion(db), /\./);
});

test("cozy places: per-item, game-covered items never needed; sales are not listed", () => {
  const { db, DATA } = fixture();
  db.exec("INSERT INTO items(id,name,usual,game_id,site_category) VALUES (1,'A',5,NULL,'Equip'),(2,'B',5,NULL,NULL),(3,'C',5,900,NULL),(4,'D',5,NULL,NULL)");
  const r = buildNeed(db, "cozy.markets", { DATA });
  assert.deepEqual(r.fresh.places, [1, 3]);
  assert.deepEqual(r.need.places, [[2, "B"], [4, "D"]]);
  assert.equal(r.fresh_until.places, 3600);
  assert.equal(r.need.sales, undefined);
});
