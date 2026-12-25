// Which hub ids cozy.markets has. It numbers its items like meowdb does; items the hub numbered itself (made from the game files) are not there.
// Only ids known to be missing are left out: anything cozy has ever sent, and any id the hub does not know, is kept.

/** @param {any} db @param {Array<number | string>} ids @returns {number[]} the ids a cozy.markets job can read, in the same order */
export function cozyIds(db, ids) {
  const item = db.prepare("SELECT source, meowdb_id, game_id FROM items WHERE id = ?");
  const seen = db.prepare("SELECT 1 AS x FROM price_points WHERE item_id = ? AND source = 'cozy.markets' UNION ALL SELECT 1 FROM scans WHERE item_id = ? AND source = 'cozy.markets' LIMIT 1");
  return ids.map(Number).filter((id) => {
    if (!Number.isInteger(id) || id <= 0) return false;
    const r = item.get(id);
    if (!r || r.meowdb_id === id) return true;
    const ownNumber = r.source === "game" || id >= 5_000_000;
    return !ownNumber || !!seen.get(id, id);
  });
}
