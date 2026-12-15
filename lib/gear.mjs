// Gear Scanner data (D2): every listing from the newest scan of each item, as compact rows, so a category scanned once can be filtered offline
// (level cap, class, price cap, how old the scan and the listing are) without asking the site again. Stat filtering is done in the page with shared/js/stat-filter.mjs.

/** The categories that have scans: [{ category, items, listings, newest }], most listings first. @param {any} db */
export function gearCategories(db) {
  return db.prepare(`
    SELECT COALESCE(NULLIF(i.site_sub, ''), i.category) AS category, COUNT(DISTINCT i.id) AS items, COUNT(l.id) AS listings, MAX(s.captured_at) AS newest
    FROM scans s JOIN items i ON i.id = s.item_id JOIN listings l ON l.scan_id = s.id
    WHERE s.id IN (SELECT MAX(id) FROM scans GROUP BY item_id) AND l.sold = 0 AND l.price > 0
    GROUP BY 1 ORDER BY listings DESC`).all().map((r) => ({ category: r.category, items: Number(r.items), listings: Number(r.listings), newest: r.newest }));
}

const num = (v) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) ? n : null; };

/**
 * Listings of the newest scan of each item. Filters (all optional): category (sub-category or category, any case), maxLevel (items above it are left out; items with no
 * level stay), job (the item is for that class or for any class), maxPrice, scannedDays (the scan is at most this old), listedDays (the listing is at most this old).
 * Cheapest first. @param {any} db @param {{ category?: string | null, maxLevel?: any, job?: string | null, maxPrice?: any, scannedDays?: any, listedDays?: any, limit?: number, offset?: number, now?: number }} o
 * @returns {{ rows: any[], total: number }}
 */
export function gearListings(db, { category = null, maxLevel = null, job = null, maxPrice = null, scannedDays = null, listedDays = null, limit = 200, offset = 0, now = Date.now() } = {}) {
  const where = ["s.id IN (SELECT MAX(id) FROM scans GROUP BY item_id)", "l.sold = 0", "l.price > 0"], args = [];   // a listing with no price is a read error, not a bargain
  if (category) { // the site's own sub-category wins over the hub's older category guess (a Reef Claw is a Dagger), the same rule as the category list
    where.push("LOWER(COALESCE(NULLIF(i.site_sub, ''), i.category)) = LOWER(?)"); args.push(category); }
  if (num(maxLevel) !== null) { where.push("(i.level IS NULL OR i.level <= ?)"); args.push(num(maxLevel)); }
  if (job) { where.push("(i.job IS NULL OR i.job = 'Any' OR i.job LIKE ?)"); args.push(`%${String(job).replace(/[%_]/g, "")}%`); }
  if (num(maxPrice) !== null) { where.push("l.price <= ?"); args.push(num(maxPrice)); }
  if (num(scannedDays) !== null) { where.push("s.captured_at >= ?"); args.push(new Date(now - num(scannedDays) * 86400e3).toISOString()); }
  if (num(listedDays) !== null) { where.push("(l.listed_at IS NULL OR l.listed_at >= ?)"); args.push(new Date(now - num(listedDays) * 86400e3).toISOString()); }
  const from = `FROM scans s JOIN items i ON i.id = s.item_id JOIN listings l ON l.scan_id = s.id WHERE ${where.join(" AND ")}`;
  const total = Number(db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args).n);
  const rows = db.prepare(`SELECT l.id AS listing_id, i.id AS item_id, i.name, COALESCE(NULLIF(i.site_sub, ''), i.category) AS category, i.level, i.job, i.icon_url, i.usual,
      l.price, l.slots, l.max_slots, l.stats_json, l.listed_at, l.channel, l.room, s.captured_at ${from} ORDER BY l.price, l.id LIMIT ? OFFSET ?`).all(...args, limit, offset)
    .map(({ stats_json, ...r }) => { let stats = {}; try { stats = JSON.parse(stats_json || "{}") || {}; } catch { /* a listing without readable stats */ } return { ...r, stats }; });
  return { rows, total };
}
