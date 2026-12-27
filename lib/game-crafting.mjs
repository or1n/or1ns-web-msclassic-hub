// Crafting recipes from the game extract (tables game_recipes and game_items, filled from Etc/CraftRecipe), in the shape the pages use:
// { discipline, kind, level, name, makes, exp, ingredients: [{ name, qty }], cost, available }.
const KIND = { Eqp: "Equipment", Consume: "Consumables", Ins: "Other" };   // everything else is a material
// The client holds the level 10 recipes, but crafting level 10 is not open yet; no game table says so.
const FIRST_CLOSED_LEVEL = 10;

const SQL = `SELECT r.level AS level, r.item_id AS item_id, r.count AS count, r.exp AS exp, r.meso AS meso, r.json AS json, s.name AS discipline, i.name AS name, i.kind AS kind
  FROM game_recipes r JOIN game_items i ON i.game_id = r.item_id LEFT JOIN game_skills s ON s.id = r.discipline ORDER BY r.discipline, r.level, r.seq`;

/** All recipes; [] before the game files are imported. ids: true adds the game item id (`game_id`) to each recipe and ingredient.
 *  @param {any} db @param {{ ids?: boolean }} [o] @returns {any[]} */
export function gameRecipes(db, { ids = false } = {}) {
  try {
    const rows = db.prepare(SQL).all(), one = db.prepare("SELECT name FROM game_items WHERE game_id = ?"), names = new Map();
    const nameOf = (id) => { if (!names.has(id)) names.set(id, String(one.get(id)?.name ?? "").trim()); return names.get(id); };
    return rows.map((r) => ({
      discipline: r.discipline ?? null, kind: KIND[r.kind] || "Materials", level: r.level, name: String(r.name).trim(), makes: r.count ?? 1, exp: r.exp ?? null,
      ingredients: Object.values(JSON.parse(r.json).Ingredients || {}).map((g) => ({ name: nameOf(Number(g.item)), qty: Number(g.count) || 1, ...(ids ? { game_id: Number(g.item) } : {}) })).filter((g) => g.name),
      cost: r.meso ?? 0, available: r.level < FIRST_CLOSED_LEVEL, ...(ids ? { game_id: r.item_id } : {}),
    }));
  } catch { return []; }   // no game tables yet
}
