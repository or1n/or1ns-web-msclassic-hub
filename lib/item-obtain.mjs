// Where an item comes from, in one object, linked by the game id (names only where a source has no id):
//   npc_shops  who sells it and for how much (meowdb card `buy`, plus the NPC shop list by name)
//   drops      which monsters drop it (meowdb card `drops`)
//   quests     quests that hand it out (game files, game_quest_items: reward or start)
//   craft      recipes that make it (`makes`) and recipes that use it (`used_in`) (game files, game_recipes, by name)
// Read-only: nothing here writes. Reference files are cached for 5 minutes.
import { gameRecipes } from "./game-crafting.mjs";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_DATA = join(import.meta.dirname, "..", "data");
const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const cache = new Map();
function ref(DATA, name, fallback) {
  const f = join(DATA, "reference", name), c = cache.get(f);
  try { const m = statSync(f).mtimeMs; if (c && c.m === m && Date.now() - c.at < 300e3) return c.v; const v = JSON.parse(readFileSync(f, "utf8")); cache.set(f, { m, at: Date.now(), v }); return v; } catch { return fallback; }
}

/** @param {any} db @param {{ game_id?: number | null, name?: string | null, meowdb_id?: number | null }} it @param {string} [DATA] */
export function obtainOf(db, it, DATA = DEFAULT_DATA) {
  const out = { npc_shops: [], drops: [], quests: [], craft: { makes: [], used_in: [] } };
  const nm = key(it.name);
  let card = null;
  try { const r = it.meowdb_id != null ? db.prepare("SELECT json FROM cards WHERE item_id = ?").get(it.meowdb_id) : null; card = r ? JSON.parse(r.json) : null; } catch { /* no card */ }
  const seen = new Set();
  for (const b of card?.buy || []) { const k = `${b.npc_id}|${b.map_id}|${b.price}`; if (seen.has(k)) continue; seen.add(k); out.npc_shops.push({ npc_id: b.npc_id ?? null, npc: b.npc ?? null, map: b.map ?? null, town: b.town ?? null, price: b.price ?? null, active: b.active !== false, source: "meowdb card" }); }
  if (nm) for (const s of ref(DATA, "npc-shops.json", { shops: [] }).shops || []) for (const x of s.items || []) if (key(x.name) === nm) {
    const k = `${s.title}|${s.map}|${x.price}`; if (seen.has(k) || out.npc_shops.some((o) => o.npc === s.title && o.price === x.price)) continue; seen.add(k);
    out.npc_shops.push({ npc_id: null, npc: s.title, map: s.map, town: s.town, price: x.price, rank: x.rank ?? null, active: s.active !== false, source: "npc shop list" });
  }
  for (const d of card?.drops || []) out.drops.push({ monster_id: d.monster_id ?? null, monster: d.monster ?? null, level: d.level ?? null, map: d.best_map ?? d.closed_map ?? null, one_in: d.one_in ?? null, share: d.share ?? null, active: d.active !== false });
  if (it.game_id != null) {
    try {
      // only items the quest hands out (game_quest_items): what a quest takes from you is not a way to get it
      for (const q of db.prepare("SELECT x.quest_id AS quest_id, q.name AS quest, x.count AS count, x.phase AS phase FROM game_quest_items x JOIN game_quests q ON q.id = x.quest_id WHERE x.item_id = ? ORDER BY x.quest_id, x.phase").all(Number(it.game_id)))
        out.quests.push({ quest_id: q.quest_id, quest: q.quest, count: q.count, phase: q.phase });
    } catch { /* no game tables yet */ }
  }
  if (nm) for (const r of gameRecipes(db)) {
    if (key(r.name) === nm) out.craft.makes.push({ discipline: r.discipline ?? null, level: r.level ?? null, ingredients: r.ingredients ?? [], cost: r.cost ?? null, available: r.available !== false });
    else if ((r.ingredients || []).some((g) => key(g.name) === nm)) out.craft.used_in.push({ product: r.name, discipline: r.discipline ?? null, level: r.level ?? null, qty: r.ingredients.find((g) => key(g.name) === nm)?.qty ?? null });
  }
  return out;
}
