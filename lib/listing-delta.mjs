// Partial listing reads. A busy item has many pages of listings, so the extension may read only those seen since the hub's
// newest scan, plus what sold, and the hub builds the whole current set again: it is stored like any full scan.
// A full read is done again after FULL_EVERY_MS, which drops listings taken down without being sold.
export const MIN_LISTINGS = 101;   // two pages or fewer are cheaper to read whole (listings plus sold is two requests)
export const FULL_EVERY_MS = 6 * 3600000;

const parse = (text) => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };

/** The scan a partial read can build on, or null when a full read is due. */
export function deltaBase(db, itemId, windowSeconds, now = Date.now()) {
  const scan = db.prepare("SELECT id, captured_at, window_seconds, listing_count, filter_json FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(itemId);
  if (!scan || Number(scan.listing_count) < MIN_LISTINGS || Number(scan.window_seconds) < windowSeconds) return null;
  const fullAt = parse(scan.filter_json).full_at ?? scan.captured_at;
  if (!(now - Date.parse(String(fullAt)) < FULL_EVERY_MS)) return null;
  const newest = db.prepare("SELECT MAX(listed_at) AS t FROM listings WHERE scan_id = ?").get(scan.id)?.t;
  return newest ? { scan_id: Number(scan.id), newest: String(newest), full_at: String(fullAt) } : null;
}

const spot = (l) => (l.shop ? `${l.shop}|${l.channel ?? ""}|${l.room ?? ""}` : null);
const statsKey = (s) => JSON.stringify(Object.entries(s ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const same = (l) => `${spot(l)}|${l.price}|${statsKey(l.stats)}`;

/**
 * Older listings plus the newly seen ones. A shop seen again replaces what it had; a sold listing goes; anything older
 * than the window before the newest sighting goes.
 */
export function mergeListings(older, fresh, sold, windowSeconds) {
  const seen = new Set(fresh.map(spot).filter(Boolean)), gone = new Set(sold.filter((l) => spot(l)).map(same));
  const all = [...fresh, ...older.filter((l) => !seen.has(spot(l)) && !gone.has(same(l)))];
  const newest = all.reduce((t, l) => Math.max(t, Date.parse(l.listed_at) || 0), 0), cutoff = newest - windowSeconds * 1000;
  return all.filter((l) => !l.listed_at || Date.parse(l.listed_at) >= cutoff);
}

/** The whole set for a partial read, or null when the scan it builds on is no longer the newest one. */
export function fullSet(db, itemId, delta, fresh, windowSeconds) {
  const base = deltaBase(db, itemId, windowSeconds);
  if (!base || base.scan_id !== Number(delta?.scan_id)) return null;
  const older = db.prepare("SELECT price, qty, slots, max_slots, stats_json, sold, confirmed, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was FROM listings WHERE scan_id = ?").all(base.scan_id)
    .map(({ stats_json, ...l }) => ({ ...l, stats: parse(stats_json) }));
  return { listings: mergeListings(older, fresh, Array.isArray(delta.sold) ? delta.sold : [], windowSeconds), full_at: base.full_at };
}
