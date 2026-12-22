import { whereSql } from "./sql-ident.mjs";
// One place for "this listing is sold / gone / fake / hidden": a flag on the listing's signature, kept in listing_flags, so every app and the extension
// leave it out for good, even when a later scan brings the same listing back. The signature is the same everywhere: price|listed_at|channel|room.
/** What a flag can say. "sold" and "gone" are facts, "fake" is a warning, "hidden" is only your wish not to see it. */
export const REASONS = ["sold", "gone", "fake", "hidden", "unavailable"];
export const sigOf = (l) => `${l.price}|${l.listed_at}|${l.channel}|${l.room}`;
/** SQL: true when the listing (alias `a` of the listings table) is NOT flagged. Put it in any query that reads listings. */
/** The "not flagged" condition for the listings table under alias `a` (a plain name; anything else throws). */
export const notFlaggedSql = (a = "l") => { if (!/^[A-Za-z_]\w*$/.test(a)) throw new Error("unsafe SQL alias"); return "NOT EXISTS (SELECT 1 FROM listing_flags f WHERE f.item_id = @.item_id AND f.sig = @.price || '|' || COALESCE(@.listed_at, 'null') || '|' || COALESCE(@.channel, 'null') || '|' || COALESCE(@.room, 'null'))".replaceAll("@", a); };

/** @param {any} db @param {{ item_id: number, sig: string, price?: number | null, reason?: string, detail?: unknown }} f */
export function flagListing(db, f) {
  const reason = REASONS.includes(String(f.reason)) ? String(f.reason) : "unavailable";
  db.prepare("INSERT OR REPLACE INTO listing_flags (item_id, sig, price, reason, detail_json, flagged_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(f.item_id, String(f.sig).slice(0, 200), Number(f.price) || null, reason, JSON.stringify(f.detail || {}).slice(0, 2000), new Date().toISOString());
  return reason;
}
/** @param {any} db */
export const restoreListing = (db, itemId, sig) => Number(db.prepare("DELETE FROM listing_flags WHERE item_id = ? AND sig = ?").run(itemId, String(sig)).changes) > 0;
/** The flagged listings, newest first (optionally of one item), with the item's name. @param {any} db @param {{ item_id?: number, reason?: string, limit?: number }} [o] */
export function listFlags(db, { item_id = 0, reason = "", limit = 100 } = {}) {
  const where = [], args = [];
  if (item_id > 0) { where.push("f.item_id = ?"); args.push(item_id); }
  if (reason) { where.push("f.reason = ?"); args.push(reason); }
  return db.prepare(`SELECT f.item_id, i.name, f.sig, f.price, f.reason, f.flagged_at FROM listing_flags f LEFT JOIN items i ON i.id = f.item_id ${whereSql(where)} ORDER BY f.flagged_at DESC LIMIT ?`).all(...args, Math.max(1, Math.min(limit, 500)));
}
