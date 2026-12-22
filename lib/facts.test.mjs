// T14: facts are appended once (idempotency keys), summaries are derived and rebuildable to the exact same bytes, ids are the key and aliases only look them up.
// Six sources, one fixture each, posted TWICE: cozy.markets (listings + sales), meowdb (daily prices), meso.watch (daily prices + sales), the game files (item stats),
// the NX catalog (items by game id) and the megaphone feed (sales with a shop). Everything runs on :memory:; the migration is the pending file, never the live one.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./db.mjs";
import * as M41 from "./migrations-pending/m41-facts-append-only.mjs";
import { appendListings, appendSale, appendDailyPrice, listingKey, saleSig, computeRollups, rebuildRollups, refreshItemRollups, rollupDigest, itemIdByAlias, nameKey } from "./facts.mjs";

function fresh() {
  const db = new DatabaseSync(":memory:");
  for (const m of ALL_MIGRATIONS) { db.exec(m.sql || ""); m.run?.(db); }
  db.exec("PRAGMA foreign_keys = OFF");
  M41.run(db);
  db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (?, ?, ?, ?, '2026-12-01')").run(1001, "Red Potion", "Use", 2000000);
  db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (?, ?, ?, ?, '2026-12-01')").run(1002, "Blue Potion", "Use", 2000001);
  db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (?, ?, ?, ?, '2026-12-01')").run(1003, "Twin", "Etc", null);
  db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (?, ?, ?, ?, '2026-12-01')").run(1004, "twin", "Etc", null);
  return db;
}
const scan = (db, item, at) => Number(db.prepare("INSERT INTO scans (item_id, window_label, captured_at, source, listing_count) VALUES (?, '24h', ?, 'cozy.markets', 0)").run(item, at).lastInsertRowid);

// ---- one fixture per source ----
const COZY_LISTINGS = [
  { item_id: 1001, price: 100, qty: 5, listed_at: "2026-12-01T10:00:00Z", channel: 1, room: 3, shop: "a" },
  { item_id: 1001, price: 100, qty: 5, listed_at: "2026-12-01T10:00:00Z", channel: 1, room: 3, shop: "a" },   // an identical second row is a second fact
  { item_id: 1001, price: 140, qty: 1, listed_at: "2026-12-01T11:00:00Z", channel: 2, room: 1, shop: "b" },
];
const COZY_SALES = [{ item_id: 1001, sold_at: "2026-12-01T12:00:00Z", price: 120, qty: 2, shop: "a", channel: 1, room: 3 }, { item_id: 1001, sold_at: "2026-12-01T13:00:00Z", price: 130, qty: 1, shop: "c", channel: 1, room: 4 }];
const MEOWDB_DAYS = [{ item_id: 1001, day: "2026-11-30", source: "meowdb", median: 110, low: 90, high: 150, n: 12 }];
const MESOWATCH = { days: [{ item_id: 1002, day: "2026-12-01", source: "meso.watch", median: 500, low: 400, high: 600, n: 4 }], sales: [{ item_id: 1002, sold_at: "2026-12-01T09:00:00Z", price: 480, qty: 1, shop: "m", channel: 3, room: 2 }] };
const GAME_STATS = [{ name_key: "red potion", name: "Red Potion", stat: "npc_price", value: 50, source: "game" }, { name_key: "twin", name: "twin", stat: "req_level", value: 5, source: "game" }];
const MEGAPHONE = [{ item_id: 1001, sold_at: "2026-12-02T08:00:00Z", price: 150, qty: 1, shop: "kerning-seller", channel: 2, room: 7 }];

function loadAll(db, s1 = scan(db, 1001, "2026-12-01T10:30:00Z")) {
  const out = {};
  out.cozyListings = appendListings(db, s1, COZY_LISTINGS);
  out.cozySales = COZY_SALES.map((s) => appendSale(db, s));
  out.meowdb = MEOWDB_DAYS.map((d) => appendDailyPrice(db, d));
  out.meso = [...MESOWATCH.days.map((d) => appendDailyPrice(db, d)), ...MESOWATCH.sales.map((s) => appendSale(db, s))];
  for (const g of GAME_STATS) db.prepare("INSERT OR IGNORE INTO item_stats (name_key, name, stat, value, source) VALUES (?, ?, ?, ?, ?)").run(g.name_key, g.name, g.stat, g.value, g.source);
  out.megaphone = MEGAPHONE.map((s) => appendSale(db, s));
  return out;
}

test("a replay of every source adds nothing: listings, sales and daily prices", () => {
  const db = fresh(), first = loadAll(db);
  assert.deepEqual(first.cozyListings, { added: 3, skipped: 0 }, "two identical rows in one scan are two facts");
  assert.deepEqual(first.cozySales, [true, true]); assert.deepEqual(first.meowdb, [true]); assert.deepEqual(first.meso, [true, true]); assert.deepEqual(first.megaphone, [true]);
  const count = () => ["listings", "sales", "daily_prices", "item_stats"].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
  const before = count();
  // the same posts again (a retry, a second tab): the same scan id replays its listings, the rest repeat as they are
  const second = { cozyListings: appendListings(db, Number(db.prepare("SELECT MAX(id) AS id FROM scans").get().id), COZY_LISTINGS), sales: [...COZY_SALES, ...MESOWATCH.sales, ...MEGAPHONE].map((s) => appendSale(db, s)), days: [...MEOWDB_DAYS, ...MESOWATCH.days].map((d) => appendDailyPrice(db, d)) };
  assert.deepEqual(second.cozyListings, { added: 0, skipped: 3 }); assert.ok(second.sales.every((x) => x === false)); assert.ok(second.days.every((x) => x === false));
  assert.deepEqual(count(), before);
});

test("a daily price is first-in: a later, different reading of the same day does not overwrite it", () => {
  const db = fresh(); assert.equal(appendDailyPrice(db, MEOWDB_DAYS[0]), true);
  assert.equal(appendDailyPrice(db, { ...MEOWDB_DAYS[0], median: 999 }), false);
  assert.equal(db.prepare("SELECT median FROM daily_prices WHERE item_id = 1001").get().median, 110);
});

test("keys: the same fields give the same key, any changed field gives another, the sale signature is stable", () => {
  assert.equal(listingKey(COZY_LISTINGS[0]), listingKey({ ...COZY_LISTINGS[0] }));
  assert.notEqual(listingKey(COZY_LISTINGS[0]), listingKey(COZY_LISTINGS[2]));
  assert.equal(saleSig(COZY_SALES[0]), saleSig({ ...COZY_SALES[0], stats_json: "{}" }), "extra fields do not change the signature");
  assert.notEqual(saleSig(COZY_SALES[0]), saleSig(COZY_SALES[1]));
});

test("a rebuild reproduces the summaries exactly, also after a replay, and the cheap per-item refresh equals the full rebuild", () => {
  const db = fresh(); loadAll(db);
  const n = rebuildRollups(db), d1 = rollupDigest(db);
  assert.ok(n >= 3);
  const rows = computeRollups(db).find((r) => r.item_id === 1001 && r.day === "2026-12-01");
  assert.deepEqual([rows.sales, rows.volume, rows.sold_low, rows.sold_median, rows.sold_high], [2, 3, 120, 120, 130]);
  assert.deepEqual([rows.listings_seen, rows.listed_low, rows.listed_median], [3, 100, 100]);
  rebuildRollups(db); assert.equal(rollupDigest(db), d1, "a second rebuild is identical");
  loadAll(db, Number(db.prepare("SELECT MAX(id) AS id FROM scans").get().id)); rebuildRollups(db); assert.equal(rollupDigest(db), d1, "replaying the sources changes nothing");
  db.exec("DELETE FROM rollup_item_day"); rebuildRollups(db); assert.equal(rollupDigest(db), d1, "a lost summary comes back exactly");
  appendSale(db, { item_id: 1001, sold_at: "2026-12-03T00:00:00Z", price: 200, qty: 1, shop: "z" });
  refreshItemRollups(db, 1001); const inc = rollupDigest(db); rebuildRollups(db); assert.equal(rollupDigest(db), inc, "incremental refresh == full rebuild");
  assert.notEqual(inc, d1);
});

test("migration m41 backfills an existing database: idem_key per listing, unique per scan, item_stats.item_id only for unambiguous names, and re-runs clean", () => {
  const db = new DatabaseSync(":memory:");
  for (const m of ALL_MIGRATIONS) { db.exec(m.sql || ""); m.run?.(db); }
  db.exec("PRAGMA foreign_keys = OFF");
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1001, 'Red Potion', 'Use', '2026-12-01')").run(); db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1003, 'Twin', 'Etc', '2026-12-01')").run(); db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1004, 'twin', 'Etc', '2026-12-01')").run();
  const s = scan(db, 1001, "2026-12-01T10:30:00Z");
  for (const l of COZY_LISTINGS) db.prepare("INSERT INTO listings (scan_id, item_id, price, qty, listed_at, channel, room, shop) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(s, l.item_id, l.price, l.qty, l.listed_at, l.channel, l.room, l.shop);
  for (const g of GAME_STATS) db.prepare("INSERT INTO item_stats (name_key, name, stat, value, source) VALUES (?, ?, ?, ?, ?)").run(g.name_key, g.name, g.stat, g.value, g.source);
  const r = M41.run(db);
  assert.deepEqual(r, { listings: 3, item_stats: 1, ambiguous_names: 1 });
  assert.equal(db.prepare("SELECT item_id FROM item_stats WHERE name_key = 'red potion'").get().item_id, 1001);
  assert.equal(db.prepare("SELECT item_id FROM item_stats WHERE name_key = 'twin'").get().item_id, null, "two items share this name: no guess");
  assert.deepEqual(appendListings(db, s, COZY_LISTINGS), { added: 0, skipped: 3 }, "the backfilled keys equal the keys appendListings makes: a replay after the migration adds nothing");
  assert.deepEqual(M41.run(db), { listings: 0, item_stats: 0, ambiguous_names: 1 }, "second run changes nothing");
  assert.throws(() => db.prepare("INSERT INTO listings (scan_id, item_id, price, idem_key) VALUES (?, 1001, 1, ?)").run(s, db.prepare("SELECT idem_key FROM listings LIMIT 1").get().idem_key), /UNIQUE/);
});

test("append-only triggers (optional): an edit or a delete of a sale or a daily price is refused", () => {
  const db = fresh(); loadAll(db); db.exec(M41.APPEND_ONLY_SQL);
  assert.throws(() => db.exec("UPDATE sales SET price = 1"), /append-only/); assert.throws(() => db.exec("DELETE FROM daily_prices"), /append-only/);
  assert.equal(appendSale(db, { item_id: 1001, sold_at: "2026-12-09T00:00:00Z", price: 5, qty: 1, shop: "n" }), true, "appending still works");
});

test("aliases: the id is the key; game id and name key only look it up, and an ambiguous name returns nothing", () => {
  const db = fresh();
  assert.equal(itemIdByAlias(db, { id: 1001 }), 1001);
  assert.equal(itemIdByAlias(db, { game_id: 2000001 }), 1002, "the NX catalog row carries a game id");
  assert.equal(itemIdByAlias(db, { name_key: nameKey("RED  potion!") }), 1001);
  assert.equal(itemIdByAlias(db, { name_key: "twin" }), null, "two items share it");
  assert.equal(itemIdByAlias(db, { id: 424242, game_id: 999 }), null);
});
