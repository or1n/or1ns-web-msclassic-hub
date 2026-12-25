// meso.watch per-world market list (https://meso.watch/data/markets/<World>/list.json), filed as declared fields only.
// One row per item and world in `mesowatch_market` (the latest read) and the ~7 day history into `daily_prices` (source "meso.watch").
// Everything in the body is hostile data: each field is checked for type, length and range here; unknown keys are dropped.

import { DAILY_UPSERT } from "./facts.mjs";
import { MESO_SOURCE } from "./meso-source.mjs";

const MAX_PRICE = 1e13;
const int = (v, max = MAX_PRICE) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null);
const real = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const DAY = /^\d{4}-\d{2}-\d{2}/;
const WORLD = /^[A-Za-z0-9 _-]{1,40}$/;

/** The game id inside a meso.watch id ("basil:02044701" -> 2044701), or null. */
export function gameIdOf(id) {
  const m = /^[a-z]{1,12}:0*(\d{1,10})$/i.exec(String(id ?? ""));
  return m ? Number(m[1]) : null;
}

/** The history array of one row: at most 14 days, each { date, median, low, high, sold }; bad entries are dropped. */
export function cleanHistory(h) {
  if (!Array.isArray(h)) return [];
  const out = [];
  for (const p of h.slice(0, 14)) {
    if (!p || typeof p !== "object" || typeof p.date !== "string" || !DAY.test(p.date)) continue;
    const median = int(p.median); if (!(median > 0)) continue;
    out.push({ date: p.date.slice(0, 10), median, low: int(p.low), high: int(p.high), sold: int(p.sold, 1e9) });
  }
  return out;
}

/** One list row as the hub keeps it, or null when it has no usable id or price. */
export function cleanRow(r) {
  if (!r || typeof r !== "object") return null;
  const gid = gameIdOf(r.id); const price = int(r.price), noAvg = r.noAvg === true;   // noAvg: the extension left the average-type fields out (the hub's newest is under an hour old)
  if (!gid || (!noAvg && !(price > 0))) return null;
  return {
    game_id: gid, no_avg: noAvg, ref: String(r.id).slice(0, 40), name: str(r.name, 200), category: str(r.category, 60), price,
    p25: int(r.p25), p75: int(r.p75), low: int(r.low), high: int(r.high), trend: real(r.trend, -1e6, 1e6), sold: int(r.sold, 1e9),
    ask_median: int(r.askMedian), asks: int(r.asks, 1e9), sell_through: real(r.sellThrough, 0, 1e6), last_sold: str(r.lastSold, 40),
    listing_shops: int(r.listingShops, 1e9), low_data: r.lowData === true ? 1 : 0, history: cleanHistory(r.history),
  };
}

/**
 * @param {any} db
 * @param {{ world?: string, rows: any[] }} body at most 5000 rows
 * @returns {{ ok: boolean, world: string, filed: number, unmatched: number, skipped: number, days: number }}
 */
export function fileMesoWatchList(db, body, at = new Date().toISOString()) {
  const world = typeof body?.world === "string" && WORLD.test(body.world) ? body.world : "Windia";
  const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 5000) : [];
  const byGame = db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1");
  const putLatest = db.prepare(`INSERT OR REPLACE INTO mesowatch_market (item_id, world, ref, name, category, price, p25, p75, low, high, trend, sold, ask_median, asks, sell_through, last_sold, listing_shops, low_data, history_json, captured_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const putDay = db.prepare(DAILY_UPSERT);
  const partial = db.prepare("UPDATE mesowatch_market SET low = ?, high = ?, sold = ?, asks = ?, sell_through = ?, last_sold = ?, listing_shops = ?, low_data = ? WHERE item_id = ? AND world = ?");
  let filed = 0, unmatched = 0, skipped = 0, days = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const raw of rows) {
      const r = cleanRow(raw); if (!r) { skipped++; continue; }
      const item = byGame.get(r.game_id); if (!item) { unmatched++; continue; }
      if (r.no_avg) {   // average-type fields stay as they are (and so does the read time, which is their mark); the live fields and the history days are updated
        const ex = db.prepare("SELECT 1 AS x FROM mesowatch_market WHERE item_id = ? AND world = ?").get(item.id, world);
        if (ex) {
          partial.run(r.low, r.high, r.sold, r.asks, r.sell_through, r.last_sold, r.listing_shops, r.low_data, item.id, world);
          for (const d of r.history) { putDay.run(item.id, d.date, MESO_SOURCE, d.median, d.low, d.high, d.sold, at); days++; }
          filed++; continue;
        }
        skipped++; continue;
      }
      putLatest.run(item.id, world, r.ref, r.name, r.category, r.price, r.p25, r.p75, r.low, r.high, r.trend, r.sold, r.ask_median, r.asks, r.sell_through, r.last_sold, r.listing_shops, r.low_data, r.history.length ? JSON.stringify(r.history) : null, at);
      for (const d of r.history) { putDay.run(item.id, d.date, MESO_SOURCE, d.median, d.low, d.high, d.sold, at); days++; }
      filed++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { ok: true, world, filed, unmatched, skipped, days };
}

/** The meso.watch market rows of an item for the item page (declared fields only), one per world. */
export function mesowatchOf(db, itemId) {
  return db.prepare("SELECT world, ref, name, category, price, p25, p75, low, high, trend, sold, ask_median, asks, sell_through, last_sold, listing_shops, low_data, history_json, captured_at FROM mesowatch_market WHERE item_id = ? ORDER BY world").all(itemId)
    .map((r) => ({ ...r, low_data: r.low_data === 1, history: r.history_json ? JSON.parse(r.history_json) : [], history_json: undefined }));
}

/** Live listings of every source, one row per (item, source, seller, channel, room, price): a post upserts its rows, so the same listing seen twice is one row.
 *  A complete post (one item's whole list) also removes that item's rows of the same source that it no longer shows; a partial feed only ages rows out after a day. */
export function ensureLiveListings(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_listings (
    item_id INTEGER NOT NULL, source TEXT NOT NULL, seller TEXT, channel INTEGER, room INTEGER, price INTEGER NOT NULL, qty INTEGER, map_name TEXT, seen TEXT, captured_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS live_listings_unique ON live_listings(item_id, source, IFNULL(seller, ''), IFNULL(channel, -1), IFNULL(room, -1), price);
    CREATE INDEX IF NOT EXISTS live_listings_item ON live_listings(item_id)`);
}
export function putLiveListings(db, itemId, source, list, at, complete) {
  ensureLiveListings(db);
  const up = db.prepare(`INSERT INTO live_listings (item_id, source, seller, channel, room, price, qty, map_name, seen, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (item_id, source, IFNULL(seller, ''), IFNULL(channel, -1), IFNULL(room, -1), price) DO UPDATE SET qty = excluded.qty, map_name = excluded.map_name, seen = excluded.seen, captured_at = excluded.captured_at`);
  const rows = new Map();
  for (const l of list) { const k = [l.seller ?? "", l.channel ?? "", l.room ?? "", l.price].join("|"), had = rows.get(k); if (had && !l.seller) had.qty += l.qty ?? 1; else rows.set(k, { ...l, qty: l.qty ?? 1 }); }
  for (const l of rows.values()) up.run(itemId, source, l.seller ?? null, l.channel ?? null, l.room ?? null, l.price, l.qty ?? 1, l.map ?? null, l.seen ?? null, at);
  if (complete) db.prepare("DELETE FROM live_listings WHERE item_id = ? AND source = ? AND captured_at <> ?").run(itemId, source, at);
  return list.length;
}
/** The listings to show for one item: the newest scan's rows (shop = seller) and the live rows, one per (seller, channel, room, price). */
export function mergedListings(db, itemId) {
  const scan = db.prepare("SELECT id FROM scans WHERE item_id = ? AND window_label NOT LIKE 'meso.watch %' ORDER BY captured_at DESC, id DESC LIMIT 1").get(itemId);
  const seen = new Set(), out = [];
  const add = (src, l) => { const k = [l.seller ?? "", l.channel ?? "", l.room ?? "", l.price].join("|"); if (seen.has(k)) return; seen.add(k); out.push({ source: src, ...l }); };
  if (scan) for (const l of db.prepare("SELECT shop AS seller, channel, room, price, qty FROM listings WHERE scan_id = ? AND price > 0").all(scan.id)) add("scan", l);
  for (const l of db.prepare("SELECT source, seller, channel, room, price, qty FROM live_listings WHERE item_id = ? AND captured_at > CASE source WHEN 'meso.watch live' THEN ? ELSE ? END").all(itemId, new Date(Date.now() - 7 * 864e5).toISOString(), new Date(Date.now() - 864e5).toISOString())) add(l.source, l);
  return out.sort((a, b) => a.price - b.price);
}

/** The world-wide recent-listings feed (`fresh/<World>.recent.json`): rows { id: "basil:<game id>", seller, price, qty, map, room, channel, seen }.
 *  Filed into live_listings per known item (source "meso.watch recent"); rows of an item that is not in the game files are dropped. At most 5000 rows. */
export function fileMesoWatchRecent(db, body, at = new Date().toISOString()) {
  const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 5000) : [];
  const byGame = new Map(db.prepare("SELECT id, game_id FROM items WHERE game_id IS NOT NULL").all().map((r) => [Number(r.game_id), r.id]));
  const groups = new Map(); let skipped = 0;
  for (const r of rows) {
    const gid = r && typeof r === "object" ? gameIdOf(r.id) : null; const itemId = gid ? byGame.get(gid) : null; const price = int(r?.price);
    if (!itemId || !price) { skipped++; continue; }
    if (!groups.has(itemId)) groups.set(itemId, []);
    groups.get(itemId).push({ price, qty: int(r.qty, 1e6) ?? 1, channel: int(r.channel, 1000), room: int(r.room, 1000), seller: str(r.seller, 40), map: str(r.map, 80), seen: str(r.seen, 40) });
  }
  let listings = 0; db.exec("BEGIN IMMEDIATE");
  try { for (const [itemId, list] of groups) listings += putLiveListings(db, itemId, "meso.watch recent", list, at, false); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { ok: true, items: groups.size, listings, skipped };
}
