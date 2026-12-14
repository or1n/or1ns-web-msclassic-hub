// A skill is "released" when the game client extract (data/game/skills.json) holds it. The Classic client does not have the
// 3rd and 4th job yet, so those skills (and their icons) are parked: kept in the hub's data, hidden from every answer.
// When a new client is extracted and these skills appear in data/game/skills.json they show again by themselves.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

let cache = { at: 0, ids: new Set() };
async function releasedIds(DATA) {
  if (Date.now() - cache.at < 60_000) return cache.ids;
  let ids = new Set();
  try { ids = new Set(JSON.parse(await readFile(join(DATA, "game", "skills.json"), "utf8")).map((s) => String(s.id))); } catch { ids = null; }
  cache = { at: Date.now(), ids: ids ?? new Set() };
  cache.none = ids === null;
  return cache.ids;
}
/** The skill id inside a catalog entry's picture address (meowdb URL or the hub's own copy). */
export const skillIdOf = (s) => (String(s?.icon_url || "").match(/\/icons\/(?:skills\/)?(\d+)\.png/) || [])[1] ?? null;

/** Catalog skills without the parked ones. When the extract is missing nothing is hidden. */
export async function releasedSkills(DATA, skills) {
  const ids = await releasedIds(DATA);
  if (cache.none || !ids.size) return skills;
  return (skills || []).filter((s) => { const id = skillIdOf(s); return id == null || ids.has(id); });
}
