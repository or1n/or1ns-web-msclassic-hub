// The extension's Hunt tab on the hub: listings of the newest scan of every item that pass stat rules (several stats, all or any), with the
// item's type, class, level and name filters. Reads listing_stats (D1), so no listing JSON is parsed here, and the maths stay on the server.
import { syncListingStats } from "./listing-stats.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";

// One rule format for every app (this is also what shared/js/stat-filter.mjs rules map to): stat, how to compare, a number. A listing that lacks the stat never matches.
export const OPS = [">=", "<=", "=", ">", "<"];
const RULE_RE = /^([A-Za-z]{2,16})(>=|<=|=|>|<|:)?(-?\d+(?:\.\d+)?)?$/;
/** "luk>=5,dex<=3,watk=30" ("luk:5" and a bare "luk" mean at least) -> [{ stat, op, min }] (bad pieces dropped, at most 8) */
export function parseRules(text) {
  const out = [];
  for (const part of String(text ?? "").split(",").slice(0, 8)) { const m = RULE_RE.exec(part.trim()); if (m) out.push({ stat: m[1], op: !m[2] || m[2] === ":" ? ">=" : m[2], min: m[3] != null ? Number(m[3]) : 1 }); }
  return out;
}
const list = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 12);

/**
 * @param {any} db
 * @param {{ rules?: Array<{ stat: string, min: number, op?: string }>, match?: "all" | "any", cat?: string, sub?: string, job?: string, lvMin?: number, lvMax?: number, name?: string,
 *   minSlots?: number | null, clean?: boolean, withinMin?: number | null, sort?: "price" | "newest" | "stat", limit?: number }} p
 */
export function huntStats(db, p) {
  try { syncListingStats(db, { batch: 2000, maxBatches: 3 }); } catch { /* the rows already filed are still searched */ }
  const rules = (p.rules || []).slice(0, 8), args = [], where = [];
  const cats = list(p.cat), subs = list(p.sub), jobs = list(p.job).filter((j) => j !== "Any");
  if (cats.length) { where.push(`i.site_category IN (${cats.map(() => "?").join(",")})`); args.push(...cats); }
  if (subs.length) { where.push(`i.site_sub IN (${subs.map(() => "?").join(",")})`); args.push(...subs); }
  if (jobs.length) { where.push(`(i.job IS NULL OR i.job = 'Any' OR ${jobs.map(() => "('/' || i.job || '/') LIKE ('%/' || ? || '/%')").join(" OR ")})`); args.push(...jobs); }
  if (p.lvMin) { where.push("(i.level IS NULL OR i.level >= ?)"); args.push(p.lvMin); }
  if (p.lvMax) { where.push("(i.level IS NULL OR i.level <= ?)"); args.push(p.lvMax); }
  if (p.name?.trim()) { where.push("LOWER(i.name) LIKE ?"); args.push("%" + p.name.trim().toLowerCase().replace(/[%_]/g, "") + "%"); }
  if (p.minSlots != null) { where.push("l.slots >= ?"); args.push(p.minSlots); }
  if (p.clean) where.push("l.slots = (SELECT MAX(x.slots) FROM listings x WHERE x.scan_id = l.scan_id)");   // the most slots any listing of the item has = its clean state
  if (p.withinMin) { where.push("l.listed_at IS NOT NULL AND l.listed_at >= ?"); args.push(new Date(Date.now() - p.withinMin * 60000).toISOString()); }
  const one = (r) => { args.push(r.stat, r.min); const op = OPS.includes(r.op) ? r.op : ">="; return `EXISTS (SELECT 1 FROM listing_stats ls WHERE ls.source = 'listing' AND ls.ref_id = l.id AND ls.stat = ? AND ls.value ${op} ?)`; };
  if (rules.length) { const conds = rules.map(one); where.push(p.match === "any" ? `(${conds.join(" OR ")})` : conds.join(" AND ")); }
  where.push(notFlaggedSql("l"));   // sold, gone, fake or hidden: left out for good
  const limit = Math.max(1, Math.min(Number(p.limit) || 100, 500));
  const order = p.sort === "newest" ? "l.listed_at DESC, l.price ASC" : p.sort === "stat" && rules.length ? "(SELECT COALESCE(SUM(ls2.value), 0) FROM listing_stats ls2 WHERE ls2.source = 'listing' AND ls2.ref_id = l.id AND ls2.stat IN (" + rules.map(() => "?").join(",") + ")) DESC, l.price ASC" : "l.price ASC, l.id DESC";
  const orderArgs = p.sort === "stat" && rules.length ? rules.map((r) => r.stat) : [];
  const from = `FROM listings l JOIN items i ON i.id = l.item_id WHERE l.scan_id = (SELECT MAX(s.id) FROM scans s WHERE s.item_id = l.item_id) AND ${where.join(" AND ")}`;
  const total = Number(db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args)?.n ?? 0);
  const rows = db.prepare(`SELECT l.id, l.item_id, i.name, i.level, i.game_id, i.usual, l.price, l.qty, l.slots, l.listed_at, l.channel, l.room, l.shop, l.shop_title, l.map_name ${from} ORDER BY ${order} LIMIT ?`).all(...args, ...orderArgs, limit);
  const stats = new Map();
  if (rows.length) for (const s of db.prepare(`SELECT ref_id, stat, value, lo, hi FROM listing_stats WHERE source = 'listing' AND ref_id IN (${rows.map(() => "?").join(",")})`).all(...rows.map((r) => r.id))) (stats.get(s.ref_id) || stats.set(s.ref_id, {}).get(s.ref_id))[s.stat] = { value: s.value, lo: s.lo, hi: s.hi };
  const items = Number(db.prepare(`SELECT COUNT(DISTINCT l.item_id) AS n ${from}`).get(...args)?.n ?? 0);
  return { matches: total, items_with_matches: items, rows: rows.map((r) => ({ ...r, stats: stats.get(r.id) || {} })) };
}
