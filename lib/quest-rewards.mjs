// Items that quests hand out, from the game's own quest data (game_quest_items): one row per item, quest and phase.
import { itemPicture } from "./game-pictures.mjs";

const cache = new WeakMap();

/** Every item a quest hands out: phase "reward" (on completion) or "start" (on accepting). Items a quest takes are not in the table.
 *  @returns {{ quest_id: number, quest: string, min_level: number, npc: string | null, game_id: number, count: number, phase: string }[]} */
export function questRewards(db) {
  try {
    return db.prepare("SELECT x.quest_id AS quest_id, q.name AS quest, COALESCE(q.min_level, 0) AS min_level, n.name AS npc, x.item_id AS game_id, x.count AS count, x.phase AS phase FROM game_quest_items x JOIN game_quests q ON q.id = x.quest_id LEFT JOIN game_npcs n ON n.id = q.start_npc ORDER BY x.quest_id, x.phase, x.seq").all()
      .map((r) => ({ ...r, npc: r.npc ?? null }));
  } catch { return []; }   // no game tables yet
}

/** The rows the Wiki's "Quest rewards" table pages through, with item name, picture and hub id. Kept for a minute. */
export function questRewardRows(db, now = Date.now()) {
  const c = cache.get(db);
  if (c && now - c.at < 60_000) return c.rows;
  const names = new Map(), hub = new Map();
  try { for (const r of db.prepare("SELECT game_id, name FROM game_items").all()) names.set(Number(r.game_id), r.name); } catch { /* no game tables */ }
  for (const r of db.prepare("SELECT game_id, MIN(id) AS id FROM items WHERE game_id IS NOT NULL GROUP BY game_id").all()) hub.set(Number(r.game_id), r.id);
  const rows = questRewards(db).map((r) => { const item = names.get(r.game_id) || "Item " + r.game_id; return { ...r, item, hub_id: hub.get(r.game_id) ?? null, icon_url: itemPicture(db, item) ?? `/data/icons/game/${r.game_id}.png` }; });
  cache.set(db, { at: now, rows });
  return rows;
}
export const QUEST_REWARD_SPEC = { fields: ["item", "game_id", "hub_id", "icon_url", "count", "phase", "quest", "quest_id", "min_level", "npc"], search: ["item", "quest", "npc"], sorts: ["item", "quest", "min_level", "npc"], defSort: "item" };
