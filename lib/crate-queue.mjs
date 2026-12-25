// The order of the meowdb pages of one crate. Price history is live market data: no item is ever left out, the ones never read or read
// more than STALE_HOURS ago come first and count as still to do.
export const STALE_HOURS = 6;

/** @param {Array<{ url: string, readAt: string | null }>} rows @param {number} [now] @returns {{ todo: string[], done: string[] }} oldest first in each */
export function byAge(rows, now = Date.now()) {
  const at = (r) => (r.readAt ? Date.parse(r.readAt) || 0 : 0);
  const sorted = [...rows].sort((a, b) => at(a) - at(b));
  const stale = (r) => now - at(r) > STALE_HOURS * 3600e3;
  return { todo: sorted.filter(stale).map((r) => r.url), done: sorted.filter((r) => !stale(r)).map((r) => r.url) };
}

/** When the hub last read this item's meowdb market data, or null. */
export function meowdbReadAt(db) {
  const q = db.prepare("SELECT MAX(t) AS t FROM (SELECT MAX(captured_at) AS t FROM daily_prices WHERE item_id = ? AND source = 'meowdb' UNION ALL SELECT MAX(captured_at) FROM meowdb_market WHERE item_id = ? UNION ALL SELECT MAX(last_poll) FROM item_poll WHERE item_id = ? AND site = 'meowdb.com')");
  return (/** @type {number} */ id) => /** @type {string | null} */ (q.get(id, id, id)?.t ?? null);
}
