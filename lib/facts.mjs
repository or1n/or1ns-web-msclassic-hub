// T14 (C2/C4): facts are appended once and never edited; summaries are derived from them and can always be rebuilt.
//   facts      listings (per scan), sales, daily_prices: each row has a natural idempotency key, so posting the same read twice (a retry, two tabs, a replay) adds nothing.
//              listings: idem_key = hash of the listing's own fields + its n-th occurrence inside one scan (two identical shop rows are two facts, a replayed scan is none)
//              sales:    sig (already UNIQUE with item_id)          daily_prices: (item_id, day, source) primary key, first reading kept (INSERT OR IGNORE)
//   summaries  rollup_item_day, one row per item and day (sales count and volume, sold low/median/high, listings seen, listed low/median), made ONLY from the facts
//   aliases    item ids are the key everywhere; name_key and game_id only look an id up (itemIdByAlias)
// The listings column idem_key and the rollup table come from lib/migrations-pending/m41-facts-append-only.mjs (not run live until the owner approves).
import { createHash } from "node:crypto";

const NUM = (v) => (v == null || v === "" ? null : Number(v));
const sha = (s) => createHash("sha1").update(s).digest("hex");
/** The name key the hub uses to match names across sources (lowercase, letters and digits, single spaces). */
export const nameKey = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The key of one listing's own fields (not its scan). @param {Record<string, any>} l */
export const listingKey = (l) => sha(JSON.stringify([NUM(l.item_id), NUM(l.price), NUM(l.qty), NUM(l.slots), NUM(l.max_slots), l.listed_at ?? null, NUM(l.stock), NUM(l.channel), NUM(l.room), l.shop ?? null, l.shop_title ?? null, l.map_name ?? null]));

const hasCol = (db, t, c) => db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(t, c) != null;

/**
 * Appends the listings of one scan, once. Returns how many were new and how many were already there.
 * @param {import("node:sqlite").DatabaseSync} db @param {number} scanId @param {Record<string, any>[]} rows
 */
export function appendListings(db, scanId, rows) {
  if (!hasCol(db, "listings", "idem_key")) throw new Error("listings.idem_key is missing: the m41 facts migration has not been applied");
  const ins = db.prepare("INSERT OR IGNORE INTO listings (scan_id, item_id, price, qty, slots, max_slots, stats_json, sold, confirmed, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was, idem_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const seen = new Map(); let added = 0, skipped = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const l of rows) {
      const base = listingKey(l), n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const r = ins.run(scanId, l.item_id, l.price, l.qty ?? null, l.slots ?? null, l.max_slots ?? null, l.stats_json ?? null, l.sold ?? null, l.confirmed ?? null, l.listed_at ?? null, l.stock ?? null, l.vs_fm ?? null, l.channel ?? null, l.room ?? null, l.shop ?? null, l.shop_title ?? null, l.map_name ?? null, l.was ?? null, base + "#" + n);
      if (Number(r.changes)) added++; else skipped++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { added, skipped };
}

/** The signature of a sale (what makes one sale one fact). @param {Record<string, any>} s */
export const saleSig = (s) => sha(JSON.stringify([NUM(s.item_id), s.sold_at ?? null, NUM(s.price), NUM(s.qty), s.shop ?? null, NUM(s.channel), NUM(s.room)])).slice(0, 24);

/** Appends one sale; a second copy is ignored. @returns {boolean} true when it was new */
export function appendSale(db, s) {
  const r = db.prepare("INSERT OR IGNORE INTO sales (item_id, sold_at, price, qty, shop, shop_title, channel, room, map_name, stats_json, captured_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(s.item_id, s.sold_at, s.price, s.qty ?? null, s.shop ?? null, s.shop_title ?? null, s.channel ?? null, s.room ?? null, s.map_name ?? null, s.stats_json ?? null, s.captured_at ?? new Date().toISOString(), s.sig || saleSig(s));
  return Number(r.changes) > 0;
}

/** Appends one day's price from one source; the first reading of (item, day, source) stays. @returns {boolean} true when it was new */
export function appendDailyPrice(db, d) {
  const r = db.prepare("INSERT OR IGNORE INTO daily_prices (item_id, day, source, median, low, high, n, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(d.item_id, d.day, d.source, d.median ?? null, d.low ?? null, d.high ?? null, d.n ?? null, d.captured_at ?? new Date().toISOString());
  return Number(r.changes) > 0;
}

/** Lower-middle median of a list of numbers (deterministic, integer-safe). */
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[(s.length - 1) >> 1]; };

/**
 * The rollup rows made from the facts, for all items or one. Pure read.
 * @returns {{ item_id: number, day: string, sales: number, volume: number, sold_low: number | null, sold_median: number | null, sold_high: number | null, listings_seen: number, listed_low: number | null, listed_median: number | null }[]}
 */
export function computeRollups(db, itemId = null) {
  const by = new Map(), row = (item_id, day) => { const k = item_id + "|" + day; let r = by.get(k); if (!r) by.set(k, r = { item_id, day, sold: [], volume: 0, listed: [] }); return r; };
  const a = itemId == null ? [] : [itemId], one = itemId != null;
  const sold = one ? db.prepare("SELECT item_id, substr(sold_at, 1, 10) AS day, price, COALESCE(qty, 1) AS qty FROM sales WHERE price > 0 AND item_id = ?") : db.prepare("SELECT item_id, substr(sold_at, 1, 10) AS day, price, COALESCE(qty, 1) AS qty FROM sales WHERE price > 0");
  const lst = one ? db.prepare("SELECT l.item_id AS item_id, substr(s.captured_at, 1, 10) AS day, l.price AS price FROM listings l JOIN scans s ON s.id = l.scan_id WHERE l.price > 0 AND l.item_id = ?") : db.prepare("SELECT l.item_id AS item_id, substr(s.captured_at, 1, 10) AS day, l.price AS price FROM listings l JOIN scans s ON s.id = l.scan_id WHERE l.price > 0");
  for (const s of sold.all(...a)) { const r = row(s.item_id, s.day); r.sold.push(s.price); r.volume += s.qty; }
  for (const l of lst.all(...a)) row(l.item_id, l.day).listed.push(l.price);
  return [...by.values()].sort((x, y) => x.item_id - y.item_id || (x.day < y.day ? -1 : x.day > y.day ? 1 : 0)).map((r) => ({
    item_id: r.item_id, day: r.day, sales: r.sold.length, volume: r.volume,
    sold_low: r.sold.length ? Math.min(...r.sold) : null, sold_median: median(r.sold), sold_high: r.sold.length ? Math.max(...r.sold) : null,
    listings_seen: r.listed.length, listed_low: r.listed.length ? Math.min(...r.listed) : null, listed_median: median(r.listed),
  }));
}

export const ROLLUP_COLS = ["item_id", "day", "sales", "volume", "sold_low", "sold_median", "sold_high", "listings_seen", "listed_low", "listed_median"];
const put = (db, rows) => { const ins = db.prepare("INSERT INTO rollup_item_day (item_id, day, sales, volume, sold_low, sold_median, sold_high, listings_seen, listed_low, listed_median) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"); for (const r of rows) ins.run(...ROLLUP_COLS.map((c) => r[c])); };

/** Rebuilds the whole summary table from the facts, in one transaction. Facts are never touched. @returns {number} rows written */
export function rebuildRollups(db) {
  const rows = computeRollups(db);
  db.exec("BEGIN IMMEDIATE");
  try { db.exec("DELETE FROM rollup_item_day"); put(db, rows); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
  return rows.length;
}

/** The cheap update after new facts for one item: same maths, one item. */
export function refreshItemRollups(db, itemId) {
  const rows = computeRollups(db, itemId);
  db.exec("BEGIN IMMEDIATE");
  try { db.prepare("DELETE FROM rollup_item_day WHERE item_id = ?").run(itemId); put(db, rows); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
}

/** One hash over every summary row, in key order: two builds are the same exactly when their digests are. */
export function rollupDigest(db) {
  const h = createHash("sha1");
  for (const r of db.prepare("SELECT item_id, day, sales, volume, sold_low, sold_median, sold_high, listings_seen, listed_low, listed_median FROM rollup_item_day ORDER BY item_id, day").all()) h.update(JSON.stringify(ROLLUP_COLS.map((c) => r[c])) + "\n");
  return h.digest("hex");
}

/**
 * Item id from an alias: { id } wins, then { game_id }, then { name_key } (only when exactly one item has that key; ambiguous names return null, never a guess).
 * @param {import("node:sqlite").DatabaseSync} db @param {{ id?: number, game_id?: number, name_key?: string }} a @returns {number | null}
 */
export function itemIdByAlias(db, { id, game_id, name_key } = {}) {
  if (id != null) { const r = db.prepare("SELECT id FROM items WHERE id = ?").get(id); if (r) return Number(r.id); }
  if (game_id != null) { const r = db.prepare("SELECT id FROM items WHERE game_id = ? ORDER BY id LIMIT 2").all(game_id); if (r.length === 1) return Number(r[0].id); }
  if (name_key) { const hits = db.prepare("SELECT id, name FROM items").all().filter((x) => nameKey(x.name) === name_key); if (hits.length === 1) return Number(hits[0].id); }   // one-off lookups; a bulk import builds its own map
  return null;
}
