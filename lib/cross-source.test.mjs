import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { fileMesoWatchRecent, putLiveListings, mergedListings } from "./mesowatch-market.mjs";
import { saleStored } from "./sales-dedup.mjs";

function mem() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE items (id INTEGER PRIMARY KEY, game_id INTEGER);
    CREATE TABLE scans (id INTEGER PRIMARY KEY, item_id INTEGER, window_label TEXT, captured_at TEXT, source TEXT);
    CREATE TABLE listings (id INTEGER PRIMARY KEY, scan_id INTEGER, item_id INTEGER, price INTEGER, qty INTEGER, channel INTEGER, room INTEGER, shop TEXT);
    CREATE TABLE sales (id INTEGER PRIMARY KEY, item_id INTEGER, sold_at TEXT, price INTEGER, shop TEXT, channel INTEGER, sig TEXT, qty INTEGER, room INTEGER, stats_json TEXT);
    INSERT INTO items VALUES (1, 1102003);`);
  return db;
}

test("live listings: the same listing from two posts is one row; a complete post drops what vanished", () => {
  const db = mem();
  const row = (price, seller) => ({ price, qty: 1, channel: 3, room: 2, seller });
  putLiveListings(db, 1, "meso.watch live", [row(100, "A"), row(200, "B")], "t1", true);
  putLiveListings(db, 1, "meso.watch live", [row(100, "A")], "t2", true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM live_listings").get().n, 1);
});

test("a partial feed never removes rows; the merged view has one row per seller, channel, room and price", () => {
  const db = mem();
  db.exec("INSERT INTO scans VALUES (1, 1, 'cozy 24h', '2026-12-21T10:00:00Z', 'cozy.markets'); INSERT INTO listings VALUES (1, 1, 1, 100, 1, 3, 2, 'A'), (2, 1, 1, 300, 1, 4, 1, 'C')");
  const at = new Date().toISOString();
  putLiveListings(db, 1, "meso.watch live", [{ price: 100, qty: 1, channel: 3, room: 2, seller: "A" }, { price: 150, qty: 1, channel: 9, room: 1, seller: "D" }], at, true);
  fileMesoWatchRecent(db, { rows: [{ id: "basil:01102003", price: 150, qty: 1, channel: 9, room: 1, seller: "D" }, { id: "basil:01102003", price: 170, seller: "E", channel: 1, room: 1 }] });
  const m = mergedListings(db, 1);
  assert.deepEqual(m.map((x) => x.price), [100, 150, 170, 300]);
});

test("the same sale from two sites is stored once", () => {
  const db = mem();
  db.exec("INSERT INTO sales (id, item_id, sold_at, price, shop, channel, sig) VALUES (1, 1, '2026-12-21T10:00:00Z', 5000, 'Mystra', 3, 'a')");
  assert.equal(saleStored(db, 1, { sold_at: "2026-12-21T10:00:40Z", price: 5000, shop: "Mystra", channel: 3 }), true);
  assert.equal(saleStored(db, 1, { sold_at: "2026-12-21T10:09:00Z", price: 5000, shop: "Mystra", channel: 3 }), false);
  assert.equal(saleStored(db, 1, { sold_at: "2026-12-21T10:00:10Z", price: 5000, shop: "Other", channel: 3 }), false);
  assert.equal(saleStored(db, 1, { sold_at: "2026-12-21T10:00:10Z", price: 5000, shop: null, channel: 3 }), false);
});
