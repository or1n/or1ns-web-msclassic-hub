// The monster list's filters and sort, as code-owned SQL fragments with bound values: level range, boss, undead, weakness,
// area (map region) and nearest town (a map's return map).
const WEAK = { F: "%F3%", I: "%I3%", L: "%L3%", H: "%H3%", S: "%S3%" };
export const WEAKNESSES = [["F", "Fire"], ["I", "Ice"], ["L", "Lightning"], ["H", "Holy"], ["S", "Poison"]];
export const MOB_SORTS = { level: "level, name", "level-desc": "level DESC, name", name: "name", hp: "hp DESC, name", exp: "exp DESC, name", "exp-hp": "CAST(exp AS REAL) / MAX(hp, 1) DESC, name" };
const IN_MAP = "EXISTS (SELECT 1 FROM json_each(game_mobs.maps_json) j JOIN game_maps m ON m.id = j.value WHERE ";

/** @param {URLSearchParams} q @returns {{ where: string[], args: any[], order: string }} */
export function mobFilters(q) {
  const where = [], args = [];
  const num = (k) => { const v = q.get(k); return v != null && v !== "" && Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null; };
  const lo = num("level_min"), hi = num("level_max"), town = num("town"), region = (q.get("region") || "").slice(0, 60), weak = WEAK[q.get("weak") || ""];
  if (lo != null) { where.push("level >= ?"); args.push(lo); }
  if (hi != null) { where.push("level <= ?"); args.push(hi); }
  for (const k of ["boss", "undead"]) if (q.get(k) === "1" || q.get(k) === "0") { where.push(k + " = ?"); args.push(Number(q.get(k))); }
  if (weak) { where.push("elem_attr LIKE ?"); args.push(weak); }
  if (region) { where.push(IN_MAP + "m.region = ?)"); args.push(region); }
  if (town != null) { where.push(IN_MAP + "m.return_map = ?)"); args.push(town); }
  return { where, args, order: MOB_SORTS[q.get("sort") || "level"] || MOB_SORTS.level };
}

/** What the filter bar offers: the areas and towns that actually hold monsters. @param {any} db */
export function mobFilterOptions(db) {
  return {
    regions: db.prepare(`SELECT DISTINCT m.region AS region FROM game_maps m WHERE m.id IN (SELECT DISTINCT j.value FROM game_mobs g, json_each(g.maps_json) j) AND m.region IS NOT NULL ORDER BY m.region`).all().map((r) => r.region),
    towns: db.prepare(`SELECT DISTINCT t.id AS id, t.name AS name FROM game_maps m JOIN game_maps t ON t.id = m.return_map WHERE m.id IN (SELECT DISTINCT j.value FROM game_mobs g, json_each(g.maps_json) j) AND t.town = 1 ORDER BY t.name`).all().map((r) => ({ id: r.id, name: r.name })),
    weaknesses: WEAKNESSES.map(([id, name]) => ({ id, name })),
  };
}
