// The ranked market queue of one site (GET /api/need?queue=1): every hub item, by lib/rank.mjs, from what was last read and what sells.
import { rank } from "./rank.mjs";

const SITES = new Set(["cozy.markets", "meso.watch", "meowdb.com"]);
export function needQueue(db, site, { limit = 200, now = Date.now() } = {}) {
  if (!SITES.has(site)) return null;
  const polls = new Map();
  for (const r of db.prepare("SELECT item_id, MAX(last_poll) AS last, SUM(n) AS n, SUM(changed) AS changed, SUM(sum_hours) AS hours FROM item_poll WHERE site = ? GROUP BY item_id").all(site)) polls.set(r.item_id, r);
  const sold = new Map(db.prepare("SELECT item_id, COUNT(*) AS n14, SUM(price * COALESCE(qty, 1)) AS v, SUM(sold_at >= ?) AS n7 FROM sales WHERE sold_at >= ? GROUP BY item_id").all(new Date(now - 7 * 864e5).toISOString(), new Date(now - 14 * 864e5).toISOString()).map((r) => [r.item_id, r]));
  let top = 0; for (const s of sold.values()) top = Math.max(top, s.v || 0);
  const items = db.prepare("SELECT id, favorite FROM items").all().map((it) => {
    const p = polls.get(it.id), s = sold.get(it.id);
    return { id: it.id, ageH: p ? (now - Date.parse(p.last)) / 36e5 : null, n: p?.n || 0, changed: p?.changed || 0, sumHours: p?.hours || 0, salesPerDay: (s?.n14 || 0) / 14,
      watch: !!it.favorite, sold7: s?.n7 || 0, turn: s && top > 0 ? Math.log1p(s.v) / Math.log1p(top) : 0 };
  });
  const queue = rank(items);
  return { site, t: new Date(now).toISOString(), total: queue.length, overdue: queue.filter((q) => q.score >= 1e6).length, queue: queue.slice(0, Math.max(1, Math.min(limit, 2000))).map((q) => [q.id, q.score, q.reason]) };
}
