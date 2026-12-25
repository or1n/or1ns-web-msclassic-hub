// The one answer to "what does this item cost": buy (what a buyer pays now) and sell (what a sale fetches), from the newest real data.
// Built on formulas/scroll/prices.mjs; listings you marked unavailable and sales marked suspect stay out.
import { pickScrollPrice } from "../formulas/scroll/prices.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";
import { notSuspectSql } from "./price-check.mjs";
import { median, TAX, WINDOWS } from "./stats.mjs";

/** The reading statements of one database, prepared once per call. */
export function priceReader(db, now = Date.now()) {
  const q = {
    scan: db.prepare("SELECT id, captured_at FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1"),
    asks: db.prepare(`SELECT l.price, l.stock, l.listed_at, l.channel, l.room FROM listings l WHERE l.scan_id = ? AND l.price > 0 AND ${notFlaggedSql("l")} ORDER BY l.price`),
    sales: db.prepare(`SELECT s.price, s.sold_at FROM sales s WHERE s.item_id = ? AND s.sold_at >= ? AND COALESCE(s.qty, 1) = 1 AND ${notSuspectSql(db, "s")}`),
    snap: db.prepare("SELECT captured_at, listed, low, p25, median FROM market_snapshots WHERE item_id = ? ORDER BY captured_at DESC LIMIT 1"),
    usual: db.prepare("SELECT captured_at FROM price_points WHERE item_id = ? AND usual IS NOT NULL ORDER BY captured_at DESC LIMIT 1"),
  };
  const since = new Date(now - WINDOWS.soldH * 36e5).toISOString();
  return (item) => {
    const scan = q.scan.get(item.id), asks = scan ? q.asks.all(scan.id) : [], sales = q.sales.all(item.id, since);
    const pick = pickScrollPrice({ asks, scanAt: scan?.captured_at ?? null, sales, usual: item.usual, usualAt: q.usual.get(item.id)?.captured_at ?? item.updated_at, snap: q.snap.get(item.id) || null }, { now });
    return { pick, asks, sales, scanAt: scan?.captured_at ?? null };
  };
}

/** high: 5+ readings at most 24 h old; medium: 3+, at most 72 h; else low. */
const confidence = (n, ageH) => (n >= 5 && ageH <= WINDOWS.dayH ? "high" : n >= 3 && ageH <= WINDOWS.soldH ? "medium" : "low");

/**
 * @param {any} db @param {number[]} ids @param {{ now?: number, factor?: (id: number) => number | null | undefined }} [o] factor: sale price as a share of the asked price (calibration)
 * @returns {Record<number, { buy: number | null, sell: number | null, usual: number | null, low: number | null, n: number, window: string | null, source: string | null, ageH: number | null, confidence: string }>}
 */
export function resolvePrices(db, ids, { now = Date.now(), factor = () => null } = {}) {
  const read = priceReader(db, now), item = db.prepare("SELECT id, usual, updated_at FROM items WHERE id = ?"), out = {};
  for (const id of ids) {
    const it = item.get(id);
    if (!it) continue;
    const { pick, sales } = read(it);
    const sold = sales.length >= 3 ? Math.round(median(sales.map((s) => s.price))) : null;
    const sell = sold ?? (pick.price == null ? null : pick.source === "asks" || pick.source === "snapshot" ? Math.round(pick.price * (factor(id) ?? 1)) : pick.price);
    const ageH = Number.isFinite(pick.ageH) ? Math.round(pick.ageH * 10) / 10 : null;
    out[id] = { buy: pick.price, sell, usual: it.usual ?? null, low: pick.min ?? null, n: pick.n, window: pick.source === "sales" ? "72h" : ageH == null ? null : ageH <= WINDOWS.buyH ? "6h" : ageH <= WINDOWS.dayH ? "24h" : "older", source: pick.source, ageH, confidence: confidence(pick.n, ageH ?? Infinity) };
  }
  return out;
}
export { TAX };
