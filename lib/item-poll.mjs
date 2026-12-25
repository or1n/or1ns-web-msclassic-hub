// When the hub last LOOKED at an item's market data (a read that found nothing counts too), so the need queue can estimate how often it changes.
const known = new WeakMap();
const has = (db) => { let v = known.get(db); if (v === undefined) { v = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'item_poll'").get() != null; if (v) known.set(db, v); } return v; };
/** n and changed decay by 0.98 a poll so the estimate follows patches. */
export function recordPoll(db, site, itemId, ds, changed, now = new Date().toISOString()) {
  if (!has(db) || !site) return;
  db.prepare(`INSERT INTO item_poll (site, item_id, ds, last_poll, n, changed, sum_hours) VALUES (?, ?, ?, ?, 1, ?, 0)
    ON CONFLICT(site, item_id, ds) DO UPDATE SET n = n * 0.98 + 1, changed = changed * 0.98 + excluded.changed,
      sum_hours = sum_hours * 0.98 + MAX(0, (julianday(excluded.last_poll) - julianday(item_poll.last_poll)) * 24), last_poll = excluded.last_poll`)
    .run(String(site).slice(0, 40), itemId, ds, now, changed ? 1 : 0);
}
