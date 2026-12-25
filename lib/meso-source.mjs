// The one name meso.watch rows are written under, and the older spelling some daily history already carries (read, never rewritten).
export const MESO_SOURCE = "meso.watch";
export const MESO_LEGACY_SOURCE = "mesowatch";

/** meso.watch's daily history, one row per item and day; the current name wins over the older one. @returns {Array<{ id: number, day: string, m: number }>} */
export const mesoDaily = (db) => db.prepare(`SELECT item_id id, day, median m FROM daily_prices d WHERE median > 0 AND (source = ? OR (source = ? AND NOT EXISTS (
  SELECT 1 FROM daily_prices x WHERE x.item_id = d.item_id AND x.day = d.day AND x.source = ? AND x.median > 0)))`).all(MESO_SOURCE, MESO_LEGACY_SOURCE, MESO_SOURCE);
