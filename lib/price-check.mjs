// What a price record may look like. "reject": structurally impossible, never stored. "suspect": stored, marked in price_quality and left out of medians,
// never deleted. Pure, except markSuspect/suspectSigs.
import { logZ, median } from "./stats.mjs";

export const MAX_PRICE = 1e13, MAX_QTY = 1e6, MAX_PLACE = 1000;
/** The game's first day: nothing was traded before it. */
export const FIRST_DAY = "2026-10-06";
const AHEAD_MS = 10 * 60000, FIRST_MS = Date.parse(FIRST_DAY + "T00:00:00Z");

/** A whole number of mesos (digit strings allowed), else null. */
export function priceOf(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,14}(\.0+)?$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= MAX_PRICE ? r : null;
}
/** Canonical ISO time, or null when unreadable, in the future or before the game existed. */
export function isoTime(v, now = Date.now()) {
  if (v == null || v === "") return null;
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(String(v));
  return Number.isFinite(t) && t >= FIRST_MS && t <= now + AHEAD_MS ? new Date(t).toISOString() : null;
}
const whole = (v, min, max) => v == null || v === "" || (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max);
/** null when the row is acceptable, else why not. @param {any} l */
export function rowProblem(l) {
  if (!l || typeof l !== "object") return "not a row";
  if (priceOf(l.price) == null) return "price";
  if (!whole(l.qty, 1, MAX_QTY)) return "qty";
  if (!whole(l.channel, 0, MAX_PLACE) || !whole(l.room, 0, MAX_PLACE)) return "place";
  if (l.currency != null && !/^mesos?$/i.test(String(l.currency))) return "currency";
  return null;
}
/** A daily aggregate: null when acceptable, else why not. */
export function dailyProblem(d, now = Date.now()) {
  const day = String(d.day ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) return "day";
  if (Date.parse(day) > now + 864e5) return "future day";
  if (priceOf(d.median) == null) return "median";
  if (d.low != null && !(Number(d.low) >= 0 && Number(d.low) <= Number(d.median) + 0.5)) return "low > median";
  if (d.high != null && !(Number(d.high) >= Number(d.median) - 0.5 && Number(d.high) <= MAX_PRICE)) return "median > high";
  if (d.n != null && !(Number(d.n) >= 0)) return "count";
  return null;
}
/**
 * Is a possible price out of line with the baseline (recent completed sales of the same item and variant)? Returns a reason or null.
 * Under 8 baseline points only a gross (20x) difference counts. Three or more baseline prices within 25 % of this one confirm it.
 */
export function suspectReason(price, baseline, { qty = 1 } = {}) {
  const base = baseline.filter((v) => v > 0);
  if (base.length < 3) return null;
  if (base.filter((v) => Math.abs(v - price) <= price * 0.25).length >= 3) return null;
  const m = median(base), ratio = price / m;
  const far = base.length >= 8 ? Math.abs(logZ(price, base)) > 3.5 : ratio > 20 || ratio < 1 / 20;
  if (!far) return null;
  if ([1000, 1e6, 0.001, 1e-6].some((u) => Math.abs(ratio / u - 1) <= 0.1)) return "unit";
  if (qty > 1 && Math.abs(price / qty / m - 1) <= 0.25) return "stack";
  return "outlier";
}
const hasTable = (db) => db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'price_quality'").get() != null;
export function markSuspect(db, kind, itemId, sig, price, reason) {
  if (hasTable(db)) db.prepare("INSERT OR IGNORE INTO price_quality (kind, item_id, sig, price, reason, at) VALUES (?, ?, ?, ?, ?, ?)").run(kind, itemId, sig, price, reason, new Date().toISOString());
}
/** SQL: the sale under alias `a` is not marked suspect ("1" on a database without the table). */
export const notSuspectSql = (db, a = "s") => {
  if (!/^[A-Za-z_]\w*$/.test(a)) throw new Error("unsafe SQL alias");
  return hasTable(db) ? "NOT EXISTS (SELECT 1 FROM price_quality q WHERE q.kind = 'sale' AND q.item_id = @.item_id AND q.sig = @.sig)".replaceAll("@", a) : "1";
};
