// The kerning.gg megaphone feed: one row per shout (item, scroll level, stat line, side, price, "vs recent" %, seller, time, world).
// Stored in `megaphone_feed`, de-duplicated on (world, name, seller, price, shouted_at). All fields are hostile data: checked here.
import { nameKey } from "./db.mjs";
import { itemIdForName } from "./megaphone.mjs";

export const MAX_FEED_ROWS = 300;
const int = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null);
const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One feed row as the hub keeps it, or null when name, side, price or time is missing or out of range. */
export function cleanFeedRow(r, defaultWorld = "") {
  if (!r || typeof r !== "object") return null;
  const name = str(r.name, 200), side = typeof r.side === "string" ? r.side.toUpperCase() : "", price = int(r.price, 1e13);
  if (!name || (side !== "SELLING" && side !== "BUYING") || !(price > 0)) return null;
  const at = typeof r.shouted_at === "string" && ISO.test(r.shouted_at) && Number.isFinite(Date.parse(r.shouted_at)) ? new Date(r.shouted_at).toISOString().slice(0, 16) + ":00.000Z" : null;
  if (!at) return null;
  const level = typeof r.level === "number" && Number.isInteger(r.level) && r.level >= 0 && r.level <= 99 ? r.level : null;
  const vs = typeof r.vs_recent === "number" && Number.isFinite(r.vs_recent) && Math.abs(r.vs_recent) <= 1e6 ? r.vs_recent : null;
  return { name, level, stat_line: str(r.stat_line, 300), side, price, vs_recent: vs, seller: str(r.seller, 60) || "", shouted_at: at, world: str(r.world, 40) || defaultWorld || "" };
}

/**
 * @param {any} db
 * @param {{ world?: string, rows: any[] }} body at most 300 rows per post
 * @returns {{ ok: boolean, added: number, duplicates: number, skipped: number, over_cap: number }}
 */
export function fileMegaphoneFeed(db, body, at = new Date().toISOString()) {
  const all = Array.isArray(body?.rows) ? body.rows : [];
  const rows = all.slice(0, MAX_FEED_ROWS);
  const world = str(body?.world, 40) || "";
  const ins = db.prepare(`INSERT OR IGNORE INTO megaphone_feed (world, name, name_key, item_id, scroll_level, stat_line, side, price, vs_recent, seller, shouted_at, captured_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const ids = new Map();
  let added = 0, skipped = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const raw of rows) {
      const r = cleanFeedRow(raw, world); if (!r) { skipped++; continue; }
      if (!ids.has(r.name)) ids.set(r.name, itemIdForName(db, r.name));
      added += Number(ins.run(r.world, r.name, nameKey(r.name), ids.get(r.name), r.level, r.stat_line, r.side, r.price, r.vs_recent, r.seller, r.shouted_at, at).changes);
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  const valid = rows.length - skipped;
  return { ok: true, added, duplicates: valid - added, skipped, over_cap: Math.max(0, all.length - MAX_FEED_ROWS) };
}

/** Newest shouts for one item (declared fields, capped), for the item page. */
export function megaphoneFeedFor(db, itemId, limit = 50) {
  return db.prepare("SELECT world, name, scroll_level, stat_line, side, price, vs_recent, seller, shouted_at FROM megaphone_feed WHERE item_id = ? ORDER BY shouted_at DESC LIMIT ?")
    .all(Number(itemId), Math.min(Math.max(Number(limit) || 50, 1), 200));
}
