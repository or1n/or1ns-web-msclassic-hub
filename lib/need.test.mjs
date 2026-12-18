import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildNeed, needVersion, PAGE, SITES } from "./need.mjs";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT, usual INTEGER, meowdb_id INTEGER, game_id INTEGER, icon_url TEXT);
    CREATE TABLE cards(item_id INTEGER PRIMARY KEY, captured_at TEXT);
    CREATE TABLE price_points(id INTEGER PRIMARY KEY, item_id INTEGER, source TEXT, captured_at TEXT);
    CREATE TABLE sales(id INTEGER PRIMARY KEY, sold_at TEXT);
    CREATE TABLE megaphone_feed(id INTEGER PRIMARY KEY, shouted_at TEXT);
    CREATE TABLE meso_prices(id INTEGER PRIMARY KEY, source TEXT, captured_at TEXT);
    CREATE TABLE mesowatch_market(item_id INTEGER, world TEXT, captured_at TEXT);`);
  const DATA = mkdtempSync(join(tmpdir(), "need-"));
  for (const d of ["icons/game", "icons/meowdb", "nexon/posts"]) mkdirSync(join(DATA, d), { recursive: true });
  return { db, DATA };
}

test("cards: only items without a card are needed; carded ids are skippable", () => {
  const { db, DATA } = fixture();
  db.exec("INSERT INTO items VALUES (1,'A',5,11,NULL,NULL),(2,'B',5,12,NULL,NULL),(3,'C',NULL,NULL,NULL,NULL); INSERT INTO cards VALUES (1,'2026-01-01')");
  const r = buildNeed(db, "meowdb.com", { DATA, ds: "cards" });
  assert.deepEqual(r.need.cards, [[12, 2, "B"]]);
  assert.deepEqual(r.fresh.cards, [11]);
  assert.deepEqual(r.have.cards, [1, "2026-01-01"]);
  assert.equal(r.fresh_until.cards, 3600);
});

test("prices: fresh within the window, stale items listed", () => {
  const { db, DATA } = fixture();
  const now = new Date().toISOString(), old = new Date(Date.now() - 48 * 3600e3).toISOString();
  db.exec(`INSERT INTO items VALUES (1,'A',5,NULL,NULL,NULL),(2,'B',5,NULL,NULL,NULL);
    INSERT INTO price_points VALUES (1,1,'cozy.markets','${now}'),(2,2,'cozy.markets','${old}')`);
  const r = buildNeed(db, "cozy.markets", { DATA, ds: "prices", hours: 6 });
  assert.deepEqual(r.fresh.prices, [1]);
  assert.deepEqual(r.need.prices, [[2, "B"]]);
});

test("icons: game icon and saved meowdb icon are covered", () => {
  const { db, DATA } = fixture();
  writeFileSync(join(DATA, "icons/game/100.png"), "x"); writeFileSync(join(DATA, "icons/meowdb/3.png"), "x");
  db.exec("INSERT INTO items VALUES (1,'A',NULL,NULL,100,NULL),(2,'B',NULL,NULL,200,NULL),(3,'C',NULL,NULL,NULL,NULL)");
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
  db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2500) INSERT INTO items SELECT i,'x',NULL,i,NULL,NULL FROM n");
  const r = buildNeed(db, "meowdb.com", { DATA, ds: "cards" });
  assert.equal(r.need.cards.length, PAGE);
  assert.equal(r.more.cards, PAGE);
  const r2 = buildNeed(db, "meowdb.com", { DATA, ds: "cards", after: r.more.cards });
  assert.equal(r2.need.cards.length, 500);
  assert.equal(buildNeed(db, "nope", { DATA }), null);
  for (const s of SITES) assert.ok(buildNeed(db, s, { DATA }));
  assert.match(needVersion(db), /\./);
});
