import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fileMesoWatchRecent } from "./mesowatch-market.mjs";

function mem() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items (id INTEGER PRIMARY KEY, game_id INTEGER);
    CREATE TABLE scans (id INTEGER PRIMARY KEY, item_id INTEGER, window_label TEXT, window_seconds INTEGER, captured_at TEXT, source TEXT, listing_count INTEGER);
    CREATE TABLE listings (id INTEGER PRIMARY KEY, scan_id INTEGER, item_id INTEGER, price INTEGER, qty INTEGER, channel INTEGER, room INTEGER, shop TEXT, map_name TEXT, listed_at TEXT);
    INSERT INTO items (id, game_id) VALUES (1, 1102003), (2, 2000002);`);
  return db;
}

test("recent feed: filed per known item into live_listings, unknown items and bad prices are dropped", () => {
  const db = mem();
  const r = fileMesoWatchRecent(db, { rows: [
    { id: "basil:01102003", price: 1480000, qty: 1, seller: "A", map: "Free Market <7>", room: 7, channel: 24, seen: "2026-12-21T16:40:29Z" },
    { id: "basil:01102003", price: 1500000, qty: 2, seller: "B" },
    { id: "basil:02000002", price: 320 },
    { id: "basil:09999999", price: 5 },
    { id: "basil:02000002", price: -4 },
    { id: "junk", price: 5 },
    null,
  ] });
  assert.deepEqual([r.items, r.listings, r.skipped], [2, 3, 4]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM live_listings").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM live_listings WHERE item_id = 1").get().n, 2);
});

test("recent feed: a body without rows files nothing", () => {
  const db = mem();
  assert.deepEqual(fileMesoWatchRecent(db, {}), { ok: true, items: 0, listings: 0, skipped: 0 });
});
