// The same sale is often seen by two sources (cozy.markets and meso.watch) with different signatures and times a few seconds apart.
// A sale counts as already stored when the item, price and seller match and the sold times are within 2 minutes (and the channel agrees when both know it).
// Without a seller there is nothing to match on, so only the exact signature (the table's UNIQUE key) stops a repeat.
export function saleStored(db, itemId, { sold_at, price, shop, channel }) {
  if (!shop) return false;
  const row = db.prepare("SELECT 1 AS x FROM sales WHERE item_id = ? AND price = ? AND shop = ? AND ABS(strftime('%s', sold_at) - strftime('%s', ?)) <= 120 AND (? IS NULL OR channel IS NULL OR channel = ?) LIMIT 1").get(itemId, Math.round(price), shop, String(sold_at), channel ?? null, channel ?? null);
  return !!row;
}
