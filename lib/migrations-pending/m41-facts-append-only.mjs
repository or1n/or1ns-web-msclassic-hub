// T14 (C2/C4), READY BUT NOT RUN. Adds what lib/facts.mjs needs: listings.idem_key (+ unique per scan), the rollup table, item_stats.item_id as a real key.
// NOT in ALL_MIGRATIONS and imported by nothing at runtime: the owner appends it to ALL_MIGRATIONS (with backup: true) when they approve a migration on live data.
// Additive only: no row is deleted or changed except the new columns being filled. Re-runnable (IF NOT EXISTS, backfill touches only NULLs).
import { listingKey, nameKey } from "../facts.mjs";

export const NAME = "m41-facts-append-only";
export const SQL = `
  ALTER TABLE listings ADD COLUMN idem_key TEXT;
  CREATE TABLE IF NOT EXISTS rollup_item_day (
    item_id INTEGER NOT NULL, day TEXT NOT NULL, sales INTEGER NOT NULL, volume INTEGER NOT NULL, sold_low INTEGER, sold_median INTEGER, sold_high INTEGER,
    listings_seen INTEGER NOT NULL, listed_low INTEGER, listed_median INTEGER, PRIMARY KEY (item_id, day)
  ) WITHOUT ROWID;
  ALTER TABLE item_stats ADD COLUMN item_id INTEGER;
  CREATE INDEX IF NOT EXISTS item_stats_item ON item_stats(item_id, stat);
`;
/** Optional, a separate decision: refuse edits and deletes of facts at the database. Off until every writer uses lib/facts.mjs (three daily_prices writers still use INSERT OR REPLACE). */
export const APPEND_ONLY_SQL = `
  CREATE TRIGGER IF NOT EXISTS sales_no_update BEFORE UPDATE ON sales BEGIN SELECT RAISE(ABORT, 'sales is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS sales_no_delete BEFORE DELETE ON sales BEGIN SELECT RAISE(ABORT, 'sales is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS daily_prices_no_update BEFORE UPDATE ON daily_prices BEGIN SELECT RAISE(ABORT, 'daily_prices is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS daily_prices_no_delete BEFORE DELETE ON daily_prices BEGIN SELECT RAISE(ABORT, 'daily_prices is append-only'); END;`;

const hasCol = (db, t, c) => db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(t, c) != null;

/** @param {import("node:sqlite").DatabaseSync} db @returns {{ listings: number, item_stats: number, ambiguous_names: number }} */
export function run(db) {
  for (const stmt of SQL.split(";").map((x) => x.trim()).filter(Boolean)) {
    if (/^ALTER TABLE (\w+) ADD COLUMN (\w+)/.test(stmt)) { const [, t, c] = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/.exec(stmt); if (hasCol(db, t, c)) continue; }
    db.exec(stmt);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS listings_idem ON listings(scan_id, idem_key) WHERE idem_key IS NOT NULL");
  // backfill listings: the n-th identical row of a scan gets #n, exactly as appendListings numbers them (rows in id order)
  let l = 0; const seen = new Map(), up = db.prepare("UPDATE listings SET idem_key = ? WHERE id = ? AND idem_key IS NULL");
  db.exec("BEGIN");
  try {
    for (const r of db.prepare("SELECT id, scan_id, item_id, price, qty, slots, max_slots, listed_at, stock, channel, room, shop, shop_title, map_name FROM listings ORDER BY scan_id, id").all()) {
      const base = listingKey(r), k = r.scan_id + "|" + base, n = (seen.get(k) || 0) + 1; seen.set(k, n);
      l += Number(up.run(base + "#" + n, r.id).changes);
    }
    // item_stats.item_id: only where the name key names exactly one item (ambiguous names stay NULL, never a guess)
    const byKey = new Map(); for (const it of db.prepare("SELECT id, name FROM items").all()) { const k = nameKey(it.name); byKey.set(k, byKey.has(k) ? null : it.id); }
    let s = 0, amb = 0; const set = db.prepare("UPDATE item_stats SET item_id = ? WHERE name_key = ? AND item_id IS NULL");
    for (const r of db.prepare("SELECT DISTINCT name_key FROM item_stats WHERE item_id IS NULL").all()) { const id = byKey.get(nameKey(r.name_key)); if (id == null) { if (byKey.has(nameKey(r.name_key))) amb++; continue; } s += Number(set.run(id, r.name_key).changes); }
    db.exec("COMMIT");
    return { listings: l, item_stats: s, ambiguous_names: amb };
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}
