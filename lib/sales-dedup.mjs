// The same sale is often seen by two sources (cozy.markets and meso.watch) with different signatures and times a few seconds apart.
// With a seller: item, price, seller and time within 2 minutes (channel agreeing when both know it).
// Without one (the extension no longer sends names): only the very same second with the same quantity, place and stats, so two different sales never merge.
const BOTH = "(? IS NULL OR channel IS NULL OR channel = ?)";
export function saleStored(db, itemId, { sold_at, price, shop, channel, room, qty, stats_json }) {
  const t = Date.parse(sold_at);
  if (!Number.isFinite(t)) return false;
  const at = (ms) => new Date(ms).toISOString(), ch = channel ?? null;
  if (shop) return !!db.prepare(`SELECT 1 AS x FROM sales WHERE item_id = ? AND sold_at BETWEEN ? AND ? AND price = ? AND shop = ? AND ${BOTH} LIMIT 1`)
    .get(itemId, at(t - 120000), at(t + 120999), Math.round(price), shop, ch, ch);
  return !!db.prepare(`SELECT 1 AS x FROM sales WHERE item_id = ? AND sold_at BETWEEN ? AND ? AND price = ? AND COALESCE(qty, 1) = ? AND ${BOTH} AND (? IS NULL OR room IS NULL OR room = ?) AND (? IS NULL OR stats_json IS NULL OR stats_json = ?) LIMIT 1`)
    .get(itemId, at(t - 999), at(t + 999), Math.round(price), qty ?? 1, ch, ch, room ?? null, room ?? null, stats_json ?? null, stats_json ?? null);
}
