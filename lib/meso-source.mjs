// The one name meso.watch rows are written under, and the older spelling some daily history already carries (read, never rewritten).
export const MESO_SOURCE = "meso.watch";
export const MESO_LEGACY_SOURCE = "mesowatch";
// meso.watch's API terms: every price of theirs an app shows carries this credit (the text is ours and fixed, never what a post sent)
export const MESO_CREDIT = Object.freeze({ name: "MesoWatch, 4-hour delayed", url: "https://meso.watch/" });
/** @template {{ source: string }} T @param {T} row @returns {T & { attribution?: typeof MESO_CREDIT }} */
export const credited = (row) => (row.source === MESO_SOURCE ? { ...row, attribution: MESO_CREDIT } : row);

/** meso.watch's daily history, one row per item and day; the current name wins over the older one. @returns {Array<{ id: number, day: string, m: number }>} */
export const mesoDaily = (db) => db.prepare(`SELECT item_id id, day, median m FROM daily_prices d WHERE median > 0 AND (source = ? OR (source = ? AND NOT EXISTS (
  SELECT 1 FROM daily_prices x WHERE x.item_id = d.item_id AND x.day = d.day AND x.source = ? AND x.median > 0)))`).all(MESO_SOURCE, MESO_LEGACY_SOURCE, MESO_SOURCE);
