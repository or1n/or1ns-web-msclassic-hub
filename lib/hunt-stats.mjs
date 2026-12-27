// The extension's Hunt tab on the hub: listings of the newest scan of every item that pass stat rules (several stats, all or any), with the
// item's type, class, level and name filters. Reads listing_stats (D1), so no listing JSON is parsed here, and the maths stay on the server.
import { syncListingStats } from "./listing-stats.mjs";
import { andWhere, oneOf } from "./sql-ident.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";

// One rule format for every app (this is also what shared/js/stat-filter.mjs rules map to): stat, how to compare, a number. A listing that lacks the stat never matches.
export const OPS = [">=", "<=", "=", ">", "<", "!="];
const RULE_RE = /^([A-Za-z]{2,16})(>=|<=|!=|=|>|<|:)?(-?\d+(?:\.\d+)?)?$/;
/** "luk>=5,dex<=3,watk=30,slots!=0" ("luk:5" and a bare "luk" mean at least) -> [{ stat, op, min }] (bad pieces dropped, at most 8) */
export function parseRules(text) {
  const out = [];
  for (const part of String(text ?? "").split(",").slice(0, 8)) { const m = RULE_RE.exec(part.trim()); if (m) out.push({ stat: m[1], op: !m[2] || m[2] === ":" ? ">=" : m[2], min: m[3] != null ? Number(m[3]) : 1 }); }
  return out;
}
const list = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 12);

/**
 * @param {any} db
 * @param {{ category?: string, cap?: number, rules?: Array<{ stat: string, min: number, op?: string }>, match?: "all" | "any", cat?: string, sub?: string, job?: string, lvMin?: number, lvMax?: number, name?: string,
 *   minSlots?: number | null, clean?: boolean, withinMin?: number | null, sort?: "price" | "newest" | "stat" | "pp", per?: string, limit?: number }} p
 */
export function huntStats(db, p) {
  try { syncListingStats(db, { batch: 2000, maxBatches: 3 }); } catch { /* the rows already filed are still searched */ }
  const rules = (p.rules || []).slice(0, 8), args = [], where = [];
  const cats = list(p.cat), subs = list(p.sub), jobs = list(p.job).filter((j) => j !== "Any");
  if (p.category) { where.push("i.category = ?"); args.push(p.category); }   // the app's own slot name (Claw, Gloves, Top ...)
  if (cats.length) { where.push(`i.site_category IN (${cats.map(() => "?").join(",")})`); args.push(...cats); }
  if (subs.length) { where.push(`i.site_sub IN (${subs.map(() => "?").join(",")})`); args.push(...subs); }
  if (jobs.length) { where.push(`(i.job IS NULL OR i.job = 'Any' OR ${jobs.map(() => "('/' || i.job || '/') LIKE ('%/' || ? || '/%')").join(" OR ")})`); args.push(...jobs); }
  if (p.lvMin) { where.push("(i.level IS NULL OR i.level >= ?)"); args.push(p.lvMin); }
  if (p.lvMax) { where.push("(i.level IS NULL OR i.level <= ?)"); args.push(p.lvMax); }
  if (p.name?.trim()) { where.push("LOWER(i.name) LIKE ?"); args.push("%" + p.name.trim().toLowerCase().replace(/[%_]/g, "") + "%"); }
  const itemWhere = [...where], itemArgs = [...args];   // everything so far is about the item; what follows is about the listing
  if (p.minSlots != null) { where.push("l.slots >= ?"); args.push(p.minSlots); }
  // clean = every slot of the item free: the game's slot count when the game files know the item, else the most slots any listing of it has
  const hasGame = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'game_items'").get();
  { const maxIn = "(SELECT MAX(x.slots) FROM listings x WHERE x.scan_id = l.scan_id)"; if (p.clean) where.push(`COALESCE(l.slots, 0) = COALESCE(${hasGame ? "(SELECT g.slots FROM game_items g WHERE g.game_id = i.game_id), " : ""}${maxIn}, 0)`); }   // a piece that cannot be scrolled (earrings) shows no slots: 0 = 0
  // the + in front of the column keeps SQLite from walking a listed_at index for it (that plan was 50 times slower)
  if (p.withinMin) { where.push("l.listed_at IS NOT NULL AND +l.listed_at >= ?"); args.push(new Date(Date.now() - p.withinMin * 60000).toISOString()); }
  // One rule, as the shared filter model reads it: a listing that lacks the stat fails the rule, except "!=" (a missing stat is "not that").
  // "slots" is the listing's own column and "level" the item's; every other stat is a row of listing_stats.
  const one = (r) => {
    const op = OPS.includes(r.op) ? r.op : ">=", neg = op === "!=";
    if (r.stat === "slots" || r.stat === "level") { const col = r.stat === "slots" ? "l.slots" : "i.level"; args.push(r.min); return neg ? `(${col} IS NULL OR ${col} != ?)` : `(${col} IS NOT NULL AND ${col} ${op} ?)`; }
    args.push(r.stat, r.min);
    return neg ? "NOT EXISTS (SELECT 1 FROM listing_stats ls WHERE ls.source = 'listing' AND ls.ref_id = l.id AND ls.stat = ? AND ls.value = ?)" : `EXISTS (SELECT 1 FROM listing_stats ls WHERE ls.source = 'listing' AND ls.ref_id = l.id AND ls.stat = ? AND ls.value ${oneOf(op, OPS)} ?)`;
  };
  if (rules.length) { const conds = rules.map(one); where.push(p.match === "any" ? `(${conds.join(" OR ")})` : conds.join(" AND ")); }
  where.push(notFlaggedSql("l"));   // sold, gone, fake or hidden: left out for good
  // price per point of one stat: ranked here, over every match, so the cheapest per point is never cut off by the price limit
  const per = p.sort === "pp" && /^[A-Za-z]{2,16}$/.test(p.per || "") ? p.per : "";
  const points = per === "slots" ? "l.slots" : "(SELECT ls3.value FROM listing_stats ls3 WHERE ls3.source = 'listing' AND ls3.ref_id = l.id AND ls3.stat = ?)";
  const perArgs = per && per !== "slots" ? [per] : [];
  if (per) { where.push(`${points} > 0`); args.push(...perArgs); }
  const limit = Math.max(1, Math.min(Number(p.limit) || 100, Number(p.cap) || 500));
  const order = per ? `l.price * 1.0 / ${points} ASC, l.price ASC` : p.sort === "newest" ? "l.listed_at DESC, l.price ASC" : p.sort === "stat" && rules.length ? "(SELECT COALESCE(SUM(ls2.value), 0) FROM listing_stats ls2 WHERE ls2.source = 'listing' AND ls2.ref_id = l.id AND ls2.stat IN (" + rules.map(() => "?").join(",") + ")) DESC, l.price ASC" : "l.price ASC, l.id DESC";
  const orderArgs = per ? perArgs : p.sort === "stat" && rules.length ? rules.map((r) => r.stat) : [];
  // start from the items that pass the filters, take each one's newest scan, then only its listings (the listings_scan index): never a pass over every listing
  const from = `FROM items i JOIN scans sc ON sc.id = (SELECT s.id FROM scans s WHERE s.item_id = i.id ORDER BY s.captured_at DESC, s.id DESC LIMIT 1) JOIN listings l ON l.scan_id = sc.id WHERE ${andWhere(where)}`;
  const tot = db.prepare(`SELECT COUNT(*) AS n, COUNT(DISTINCT l.item_id) AS d ${from}`).get(...args), total = Number(tot?.n ?? 0), items = Number(tot?.d ?? 0);
  const rows = db.prepare(`SELECT l.id, l.item_id, i.name, i.level, i.game_id, i.usual, i.icon_url, l.price, l.qty, l.slots, l.listed_at, l.channel, l.room, l.shop, l.shop_title, l.map_name, l.vs_fm, sc.captured_at AS scan_at, sc.window_label AS scan_window ${from} ORDER BY ${order} LIMIT ?`).all(...args, ...orderArgs, limit);
  const stats = new Map();
  if (rows.length) for (const s of db.prepare(`SELECT ref_id, stat, value, lo, hi FROM listing_stats WHERE source = 'listing' AND ref_id IN (${rows.map(() => "?").join(",")})`).all(...rows.map((r) => r.id))) (stats.get(s.ref_id) || stats.set(s.ref_id, {}).get(s.ref_id))[s.stat] = { value: s.value, lo: s.lo, hi: s.hi };
  const scanned = Number(db.prepare(`SELECT COUNT(*) AS n FROM items i WHERE ${andWhere(itemWhere)} AND EXISTS (SELECT 1 FROM scans s WHERE s.item_id = i.id)`).get(...itemArgs)?.n ?? 0);
  return { matches: total, items_with_matches: items, items_scanned: scanned, rows: rows.map((r) => ({ ...r, stats: stats.get(r.id) || {} })) };
}
