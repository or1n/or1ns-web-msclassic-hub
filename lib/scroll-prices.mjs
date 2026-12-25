// Every scroll's planning price in one call (GET /api/scroll-prices), from the hub's one price resolver (lib/price-resolve.mjs).
import { priceReader } from "./price-resolve.mjs";

export function scrollPrices(db, { now = Date.now() } = {}) {
  const items = db.prepare("SELECT id, name, usual, updated_at FROM items WHERE category = 'Scrolls'").all();
  const read = priceReader(db, now);
  const soldQ = db.prepare("SELECT COUNT(*) n FROM sales WHERE item_id = ? AND sold_at >= ?");
  const since7 = new Date(now - 7 * 864e5).toISOString(), since30 = new Date(now - 30 * 864e5).toISOString();
  const out = {};
  for (const it of items) {
    const { pick, asks, scanAt } = read(it);
    // Stackable items are only planned with when they can really be bought: fresh asks from 3+ sellers, or 3+ sales in the last 3 days.
    const sold7 = soldQ.get(it.id, since7).n, sold30 = soldQ.get(it.id, since30).n;
    const available = (pick.source === "asks" && pick.n >= 3) || pick.source === "sales";
    out[it.id] = { ...pick, available, sold7, sold30, usual: it.usual, scanAt, book: pick.source === "asks" ? asks.slice(0, 80).map((l) => ({ price: l.price, stock: Math.max(1, l.stock || 1) })) : null };
  }
  return { at: new Date(now).toISOString(), prices: out };
}
