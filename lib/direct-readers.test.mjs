import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { fileMesoWatchList, mesowatchOf, gameIdOf, cleanRow } from "./mesowatch-market.mjs";
import { fileMegaphoneFeed, cleanFeedRow, megaphoneFeedFor, MAX_FEED_ROWS } from "./megaphone-feed.mjs";
import { checkBody } from "./ingest-shapes.mjs";

const fresh = () => { const db = openDb(join(mkdtempSync(join(tmpdir(), "readers-")), "t.db")); db.prepare("INSERT INTO items (id, name, game_id, updated_at) VALUES (1, 'Maple Claw', 1472000, 'x'), (2, 'Twin', 5, 'x'), (3, 'Twin', 6, 'x')").run(); return db; };
const row = (o = {}) => ({ id: "basil:01472000", name: "Maple Claw", category: "Weapon", price: 1500000, p25: 1400000, p75: 1600000, low: 1300000, high: 1700000, trend: 3.5, sold: 12, askMedian: 1550000, asks: 4, sellThrough: 0.4, lastSold: "2026-12-10T10:00:00Z", listingShops: 3, lowData: false,
  history: [{ date: "2026-12-09", median: 1490000, low: 1400000, high: 1600000, sold: 5 }, { date: "bad", median: 1 }, { date: "2026-12-10", median: 1500000, low: null, high: null, sold: 7 }], ...o });

test("game ids are read from meso.watch ids", () => {
  assert.equal(gameIdOf("basil:02044701"), 2044701); assert.equal(gameIdOf("x"), null); assert.equal(gameIdOf("basil:12; DROP"), null);
  assert.equal(cleanRow({ id: "basil:1", price: -5 }), null); assert.equal(cleanRow({ id: "basil:1", price: 1e15 }), null);
});

test("a meso.watch list is filed per item, history goes to daily_prices, unknown ids are counted not guessed", () => {
  const db = fresh();
  const r = fileMesoWatchList(db, { world: "Windia", rows: [row(), row({ id: "basil:99999999" }), row({ id: "nope" }), { id: "basil:01472000", price: "1e9" }, null] });
  assert.deepEqual([r.filed, r.unmatched, r.skipped, r.days], [1, 1, 3, 2]);
  const m = mesowatchOf(db, 1); assert.equal(m.length, 1);
  assert.equal(m[0].price, 1500000); assert.equal(m[0].ask_median, 1550000); assert.equal(m[0].low_data, false); assert.equal(m[0].history.length, 2); assert.equal(m[0].history_json, undefined);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM daily_prices WHERE item_id = 1 AND source = 'meso.watch'").get().n, 2);
  fileMesoWatchList(db, { world: "Windia", rows: [row({ price: 1600000 })] });
  assert.equal(mesowatchOf(db, 1)[0].price, 1600000, "a newer read replaces the latest row");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mesowatch_market").get().n, 1);
  assert.equal(fileMesoWatchList(db, { world: "bad;world!", rows: [row()] }).world, "Windia");
});

const shout = (o = {}) => ({ name: "Maple Claw", level: 17, stat_line: "ATT +12", side: "selling", price: 1500000, vs_recent: -4.2, seller: "Bob", shouted_at: "2026-12-10T10:03:41Z", world: "Windia", ...o });

test("megaphone feed rows are validated and de-duplicated on world, name, seller, price and time", () => {
  const db = fresh();
  assert.equal(cleanFeedRow(shout({ side: "TRADE" })), null); assert.equal(cleanFeedRow(shout({ price: 0 })), null); assert.equal(cleanFeedRow(shout({ shouted_at: "yesterday" })), null);
  assert.equal(cleanFeedRow(shout({ level: 500 })).level, null);
  const a = fileMegaphoneFeed(db, { rows: [shout(), shout(), shout({ seller: "Amy" }), shout({ price: -1 })] });
  assert.deepEqual([a.added, a.duplicates, a.skipped], [2, 1, 1]);
  assert.equal(fileMegaphoneFeed(db, { rows: [shout()] }).added, 0, "the same shout again adds nothing");
  const f = megaphoneFeedFor(db, 1); assert.equal(f.length, 2); assert.equal(f[0].side, "SELLING");
  assert.equal(fileMegaphoneFeed(db, { rows: [shout({ name: "Twin" })] }).added, 1);
  assert.equal(db.prepare("SELECT item_id FROM megaphone_feed WHERE name = 'Twin'").get().item_id, null, "a shared name is never guessed");
  const many = Array.from({ length: MAX_FEED_ROWS + 20 }, (_, i) => shout({ price: 1000 + i }));
  assert.equal(fileMegaphoneFeed(db, { rows: many }).over_cap, 20);
});

test("the post shapes cap rows", () => {
  assert.equal(checkBody("/api/megaphone/feed", { rows: Array.from({ length: 301 }, () => ({})) }).ok, false);
  assert.equal(checkBody("/api/megaphone/feed", { rows: [shout()] }).ok, true);
  assert.equal(checkBody("/api/mesowatch/list", { world: "Windia", rows: [row()] }).ok, true);
  assert.equal(checkBody("/api/mesowatch/list", { rows: [] }).ok, false);
});
