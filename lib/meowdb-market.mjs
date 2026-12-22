// meowdb price data filed straight into the hub database: the daily history (daily_prices, sources "meowdb" asking and "meowdb-sold" sold) and the
// market summary of an item (meowdb_market: usual price, check counts, 24 h and 7 day medians). Nothing is kept as a saved file.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Hub item for a meowdb item id (items.meowdb_id), or null. */
export const itemByMeowdbId = (db, meowdbId) => db.prepare("SELECT id FROM items WHERE meowdb_id = ? LIMIT 1").get(meowdbId) || null;

/** @param {any} db @param {number} itemId @param {any} d the `json` of item-price-history { points: [{ day, low, median, high, count }], soldCandles?: [...] } @returns {number} rows filed */
export function fileHistory(db, itemId, d, at = new Date().toISOString()) {
  const put = db.prepare("INSERT OR REPLACE INTO daily_prices (item_id, day, source, median, low, high, n, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  let filed = 0;
  for (const r of Array.isArray(d.points) ? d.points : []) { if (!r?.day) continue; put.run(itemId, String(r.day).slice(0, 10), "meowdb", n(r.median), n(r.low), n(r.high), n(r.count), at); filed++; }
  for (const c of Array.isArray(d.soldCandles) ? d.soldCandles : []) { if (!c?.time) continue; put.run(itemId, String(c.time).slice(0, 10), "meowdb-sold", n(c.median), n(c.low), n(c.high), n(c.count), at); filed++; }
  return filed;
}

/** @param {any} db @param {number} itemId @param {any} d the `json` of item-market-summary. One row per item and condition; a newer summary replaces the older. */
export function fileSummary(db, itemId, d, at = new Date().toISOString()) {
  const j = (v) => (v && typeof v === "object" ? JSON.stringify(v) : null);
  db.prepare(`INSERT OR REPLACE INTO meowdb_market (item_id, condition, usual, price_checks, sold_checks, finished_trades, cheapest_sell, best_buy, for_sale, newest_price_at, last24h_json, last7d_json, outliers_json, captured_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(itemId, String(d.condition || "clean").slice(0, 20), n(d.usual), n(d.priceChecks), n(d.soldChecks), n(d.finishedTrades), n(d.cheapestSell), n(d.bestBuy), n(d.forSale),
    typeof d.newestPriceAt === "string" ? d.newestPriceAt.slice(0, 40) : null, j(d.last24h), j(d.last7d), j(d.outlierBounds), at);
  return 1;
}

/** Files one posted meowdb api answer ({ url, json, name? }) by kind. Returns { kind, filed, item_found }. */
export function fileApiAnswer(db, body, itemId) {
  const url = String(body.url || ""), d = body.json;
  if (!itemId || !d || typeof d !== "object") return { kind: null, filed: 0, item_found: !!itemId };
  if (/item-price-history/.test(url) && Array.isArray(d.points)) return { kind: "history", filed: fileHistory(db, itemId, d), item_found: true };
  if (/item-market-summary/.test(url)) return { kind: "summary", filed: fileSummary(db, itemId, d), item_found: true };
  return { kind: null, filed: 0, item_found: true };
}

/** The market summary rows of an item for the item page (declared fields only). */
export function marketOf(db, itemId) {
  return db.prepare("SELECT condition, usual, price_checks, sold_checks, finished_trades, cheapest_sell, best_buy, for_sale, newest_price_at, last24h_json, last7d_json, outliers_json, captured_at FROM meowdb_market WHERE item_id = ?").all(itemId)
    .map((r) => ({ ...r, last24h: r.last24h_json ? JSON.parse(r.last24h_json) : null, last7d: r.last7d_json ? JSON.parse(r.last7d_json) : null, outlier_bounds: r.outliers_json ? JSON.parse(r.outliers_json) : null, last24h_json: undefined, last7d_json: undefined, outliers_json: undefined }));
}

/** One-time import of the old saved api answers (data/research/meowdb-api/*.json). Files each by its meowdb item id; the newest file of a kind wins. */
export function importMeowdbApiFolder(db, DATA) {
  const dir = join(DATA, "research", "meowdb-api");
  const out = { files: 0, history_rows: 0, summaries: 0, items: new Set(), unmatched: 0 };
  if (!existsSync(dir)) return { ...out, items: 0 };
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const f of readdirSync(dir).sort()) {   // oldest first, so the newest answer is written last
      let b; try { b = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
      if (b.world && !/windia/i.test(String(b.world))) continue;
      const mid = Number(b.json?.itemId); if (!mid) continue;
      const item = itemByMeowdbId(db, mid); if (!item) { out.unmatched++; continue; }
      const r = fileApiAnswer(db, b, item.id); out.files++; out.items.add(item.id);
      if (r.kind === "history") out.history_rows += r.filed; else if (r.kind === "summary") out.summaries += r.filed;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { ...out, items: out.items.size };
}
