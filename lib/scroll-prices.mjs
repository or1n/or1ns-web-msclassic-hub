// Every scroll's planning price in one call (GET /api/scroll-prices): latest scan's asks, the last 72 h of sales and the usual price,
// picked by formulas/scroll/prices.mjs. Listings the user marked unavailable stay out, as in /api/listings.
import { pickScrollPrice } from "../formulas/scroll/prices.mjs";

export function scrollPrices(db, { now = Date.now() } = {}) {
  const items = db.prepare("SELECT id, name, usual, updated_at FROM items WHERE category = 'Scrolls'").all();
  const scanQ = db.prepare("SELECT id, captured_at FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1");
  const asksQ = db.prepare("SELECT price, stock, listed_at, channel, room FROM listings WHERE scan_id = ? AND price > 0 ORDER BY price");
  const flagsQ = db.prepare("SELECT sig FROM listing_flags WHERE item_id = ?");
  const since = new Date(now - 72 * 36e5).toISOString();
  const salesQ = db.prepare("SELECT price, sold_at FROM sales WHERE item_id = ? AND sold_at >= ? AND COALESCE(qty, 1) = 1");
  const usualQ = db.prepare("SELECT captured_at FROM price_points WHERE item_id = ? AND usual IS NOT NULL ORDER BY captured_at DESC LIMIT 1");
  const out = {};
  for (const it of items) {
    const scan = scanQ.get(it.id);
    const gone = new Set(flagsQ.all(it.id).map((f) => f.sig));
    const asks = scan ? asksQ.all(scan.id).filter((l) => !gone.has(`${l.price}|${l.listed_at}|${l.channel}|${l.room}`)) : [];
    const pick = pickScrollPrice({ asks, scanAt: scan?.captured_at ?? null, sales: salesQ.all(it.id, since), usual: it.usual, usualAt: usualQ.get(it.id)?.captured_at ?? it.updated_at }, { now });
    out[it.id] = { ...pick, usual: it.usual, scanAt: scan?.captured_at ?? null, book: pick.source === "asks" ? asks.slice(0, 80).map((l) => ({ price: l.price, stock: Math.max(1, l.stock || 1) })) : null };
  }
  return { at: new Date(now).toISOString(), prices: out };
}
