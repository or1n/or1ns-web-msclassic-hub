// Finds (and, only when asked, removes) rows that are provably impossible by the rules in lib/price-check.mjs. Outliers are NOT touched.
import { tbl, andWhere } from "./sql-ident.mjs";
import { FIRST_DAY, MAX_PRICE, dailyProblem, rowProblem } from "./price-check.mjs";
import { knownHost } from "./rate-limits.mjs";

const unreadable = (t, now) => !(Date.parse(t) <= now + 10 * 60000);
const tooEarly = (t) => Date.parse(t) < Date.parse(FIRST_DAY + "T00:00:00Z");
/** table -> { sql (columns needed), key (columns that identify a row), bad(row, now) -> reason | null }. */
const RULES = {
  listings: { sql: "SELECT id, price, qty, channel, room FROM listings", key: ["id"], bad: (r) => rowProblem(r) },
  sales: { sql: "SELECT id, price, qty, channel, room, sold_at FROM sales", key: ["id"], bad: (r, now) => rowProblem(r) ?? (unreadable(r.sold_at, now) ? "time" : tooEarly(r.sold_at) ? "before the game" : null) },
  daily_prices: { sql: "SELECT item_id, day, source, median, low, high, n FROM daily_prices", key: ["item_id", "day", "source"], bad: (r, now) => dailyProblem(r, now) },
  // NX price history: one owner-entered or site price per item and day
  nx_ledger_days: { sql: "SELECT item_id, day, price FROM nx_ledger_days", key: ["item_id", "day"], bad: (r, now) => dailyProblem({ day: r.day, median: r.price }, now) },
  meso_prices: { sql: "SELECT id, per_1k, captured_at FROM meso_prices", key: ["id"], bad: (r, now) => (!(r.per_1k > 0) || r.per_1k > MAX_PRICE ? "rate" : unreadable(r.captured_at, now) ? "time" : null) },
  rate_limits: { sql: "SELECT id, host, path, wait_ms, at FROM rate_limits", key: ["id"], bad: (r, now) => (!knownHost(String(r.host)) ? "host" : unreadable(r.at, now) ? "time" : r.wait_ms != null && !(r.wait_ms >= 0 && r.wait_ms <= 864e5) ? "wait" : null) },
};

/** @returns {Record<string, { rows: number, bad: number, reasons: Record<string, number>, removed: number }>} dry run unless apply is true */
export function pruneInvalid(db, { apply = false, now = Date.now() } = {}) {
  const out = {}, has = db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?");
  for (const [table, rule] of Object.entries(RULES)) {
    if (!has.get(table)) continue;
    const res = (out[table] = { rows: 0, bad: 0, reasons: {}, removed: 0 }), bad = [];
    for (const r of db.prepare(rule.sql).iterate()) {
      res.rows++;
      const why = rule.bad(r, now);
      if (!why) continue;
      res.bad++; res.reasons[why] = (res.reasons[why] || 0) + 1; bad.push(rule.key.map((k) => r[k]));
    }
    if (!apply || !bad.length) continue;
    const del = db.prepare(`DELETE FROM ${tbl(db, table)} WHERE ${andWhere(rule.key.map((k) => k + " = ?"))}`);
    db.exec("BEGIN IMMEDIATE");
    try { for (const k of bad) res.removed += Number(del.run(...k).changes); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return out;
}

/** NX price history file ([{ taken_at, items: [{ name, typical }] }] or { snapshots: [...] }): drops rows with no possible price and snapshots with no readable time. */
export function pruneHistory(json, now = Date.now()) {
  const snaps = Array.isArray(json) ? json : json?.snapshots || [];
  let rows = 0, bad = 0;
  const kept = [];
  for (const s of snaps) {
    const items = s.items || [];
    rows += items.length;
    if (unreadable(s.taken_at, now)) { bad += items.length; continue; }
    const good = items.filter((x) => x.typical == null || (x.typical > 0 && x.typical <= MAX_PRICE));
    bad += items.length - good.length;
    kept.push({ ...s, items: good });
  }
  return { rows, bad, value: Array.isArray(json) ? kept : { ...json, snapshots: kept } };
}
