import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fileHistory } from "./meowdb-market.mjs";
import { fileMesoWatchList } from "./mesowatch-market.mjs";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, game_id INTEGER);
    CREATE TABLE daily_prices (item_id INTEGER NOT NULL, day TEXT NOT NULL, source TEXT NOT NULL, median INTEGER, low INTEGER, high INTEGER, n INTEGER, captured_at TEXT NOT NULL, PRIMARY KEY (item_id, day, source));
    CREATE TABLE mesowatch_market (item_id INTEGER NOT NULL, world TEXT NOT NULL, ref TEXT, name TEXT, category TEXT, price INTEGER, p25 INTEGER, p75 INTEGER, low INTEGER, high INTEGER, trend REAL, sold INTEGER, ask_median INTEGER, asks INTEGER, sell_through REAL, last_sold TEXT, listing_shops INTEGER, low_data INTEGER NOT NULL DEFAULT 0, history_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (item_id, world));
    INSERT INTO items VALUES (1, 100);`);
  return db;
}
const days = (db) => db.prepare("SELECT day, median, captured_at FROM daily_prices WHERE item_id = 1 AND source = 'meowdb' ORDER BY day").all().map((r) => ({ ...r }));

test("history: an overlapping read merges without duplicates, the newer value replaces the older, the join has no gap", () => {
  const db = fixture();
  fileHistory(db, 1, { points: [{ day: "2026-01-01", median: 10 }, { day: "2026-01-02", median: 20 }, { day: "2026-01-03", median: 30 }] }, "t1");
  // the next read starts two days back (overlap): day 2 repeated, day 3 corrected (it was incomplete), day 4 new
  fileHistory(db, 1, { points: [{ day: "2026-01-02", median: 20 }, { day: "2026-01-03", median: 35 }, { day: "2026-01-04", median: 40 }] }, "t2");
  assert.deepEqual(days(db), [
    { day: "2026-01-01", median: 10, captured_at: "t1" }, { day: "2026-01-02", median: 20, captured_at: "t2" },
    { day: "2026-01-03", median: 35, captured_at: "t2" }, { day: "2026-01-04", median: 40, captured_at: "t2" }]);
});

test("meso.watch list: a row without average fields updates the live fields and history, keeps price and read time", () => {
  const db = fixture();
  const row = { id: "basil:00000100", name: "A", price: 500, p25: 400, p75: 600, trend: 3, low: 450, high: 700, sold: 5, askMedian: 520, asks: 9, lastSold: "1h", listingShops: 3, history: [{ date: "2026-01-01", median: 480 }] };
  assert.equal(fileMesoWatchList(db, { world: "Windia", rows: [row] }, "t1").filed, 1);
  const r2 = { id: "basil:00000100", name: "A", price: null, p25: null, p75: null, trend: null, askMedian: null, noAvg: true, low: 430, high: 710, sold: 7, asks: 11, lastSold: "2m", listingShops: 4, history: [{ date: "2026-01-01", median: 490 }, { date: "2026-01-02", median: 510 }] };
  const res = fileMesoWatchList(db, { world: "Windia", rows: [r2] }, "t2");
  assert.equal(res.filed, 1);
  const m = db.prepare("SELECT price, p25, low, sold, asks, last_sold, captured_at FROM mesowatch_market WHERE item_id = 1").get();
  assert.deepEqual({ ...m }, { price: 500, p25: 400, low: 430, sold: 7, asks: 11, last_sold: "2m", captured_at: "t1" });
  assert.deepEqual(db.prepare("SELECT day, median FROM daily_prices WHERE item_id = 1 AND source = 'meso.watch' ORDER BY day").all().map((r) => ({ ...r })), [{ day: "2026-01-01", median: 490 }, { day: "2026-01-02", median: 510 }]);
  // no existing row and no average fields: nothing to update
  assert.equal(fileMesoWatchList(fixture(), { world: "Windia", rows: [r2] }, "t2").filed, 0);
});
