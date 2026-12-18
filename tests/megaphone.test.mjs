import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { saveMegaphone, megaphoneHistory, itemIdForName } from "../lib/megaphone.mjs";
import { fileMesoWatchSold } from "../lib/ingest-mesowatch.mjs";

const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, game_id INTEGER); INSERT INTO items VALUES (1, 'Maple Claw', 1472000), (2, 'Twin', 5), (3, 'Twin', 6);");
const text = "Maple Claw Weapons ⸱ shouted by 12 players Selling 7-day median 1.5m 4 players Buying 7-day median 900k 2 players";
const r = saveMegaphone(db, { url: "https://kerning.gg/x", text });
assert.equal(r.ok, true); assert.equal(r.item_id, 1); assert.equal(r.sell_median, 1500000); assert.equal(r.buy_median, 900000);
assert.equal(megaphoneHistory(db, 1).length, 1); saveMegaphone(db, { text }); assert.equal(megaphoneHistory(db, 1).length, 1, "one row per item and day");
assert.equal(itemIdForName(db, "Twin"), null, "a shared name is never guessed"); assert.equal(itemIdForName(db, "nobody"), null);

db.exec("CREATE TABLE sales (item_id INTEGER, sold_at TEXT, price INTEGER, qty INTEGER, shop TEXT, shop_title TEXT, channel INTEGER, room INTEGER, map_name TEXT, stats_json TEXT, captured_at TEXT, sig TEXT UNIQUE)");
const rows = [{ id: "a1", time: "2026-12-10T10:00:00Z", price: 1000, qty: 1, seller: "x", location: "Free Market <5>" }, { time: "", price: 5 }, { id: "a1", time: "2026-12-10T10:00:00Z", price: 1000 }];
assert.deepEqual(fileMesoWatchSold(db, "basil:01472000", rows), { matched: true, item_id: 1, added: 1 });
assert.equal(fileMesoWatchSold(db, "basil:01472000", rows).added, 0, "the same sold list twice adds nothing");
assert.equal(fileMesoWatchSold(db, "basil:99999999", rows).matched, false);
console.log("ok");
