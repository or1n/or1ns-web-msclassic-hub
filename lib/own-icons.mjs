// One place that makes every picture the hub hands out come from the game extract (data/icons/game, data/sprites/skills),
// not from meowdb, cozy.markets or maplestory.io. Applied to every JSON answer in server.mjs and to the icon routes.
//   item icon:  /data/icons/game/<game id>.png
//   skill icon: /data/sprites/skills/<7-digit skill id>/icon.png
// A picture the game extract does not hold (for example 3rd and 4th job skills, which the client does not have) is
// never taken from another site: an item or skill keeps the hub's own saved copy (data/icons/...).
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DATA = fileURLToPath(new URL("../data/", import.meta.url));
const KEYS = new Set(["icon", "icon_url", "iconUrl", "iconSrc", "full"]);
const ITEM_COPY = /^\/data\/icons\/(?:meowdb|maplestory|cozy)\/(\d+)\.(?:png|gif|webp)$/;
const ITEM_SITE = /^https?:\/\/(?:cdn\.meowdb\.com\/icons\/|maplestory\.io\/api\/[^?#]*\/item\/)(\d{7,8})(?:\/|\.png|$)/;
const SKILL_SITE = /^https?:\/\/(?:www\.)?meowdb\.com\/msclassic\/classes\/icons\/(\d+)\.png/;
const SKILL_COPY = /^\/data\/icons\/skills\/(\d+)\.png$/;

let sets = { at: 0, items: new Set(), skills: new Set() };
function have(dataDir = DATA) {
  const now = Date.now();
  if (now - sets.at > 60_000) {
    const ls = (d) => { try { return readdirSync(dataDir + d); } catch { return []; } };
    sets = { at: now, items: new Set(ls("icons/game").map((f) => f.replace(/\.png$/, ""))), skills: new Set(ls("sprites/skills")) };
  }
  return sets;
}
/** For tests: forget the cached folder listing and use these sets. */
export function setIconSets(items, skills) { sets = { at: Date.now() + 3_600_000, items: new Set(items.map(String)), skills: new Set(skills.map(String)) }; }

export const itemIcon = (gameId) => (gameId != null && have().items.has(String(gameId)) ? `/data/icons/game/${gameId}.png` : null);
export const skillIcon = (skillId) => { const k = String(skillId).padStart(7, "0"); return have().skills.has(k) ? `/data/sprites/skills/${k}/icon.png` : null; };

/** { name: picture address } for item rows; a row with no saved picture gets the game extract's one for its game id. */
export function iconsByName(rows) {
  const out = {};
  for (const r of rows) {
    const src = r.icon_url || "", url = (src && ownIconFor(src, r.game_id ?? null)) || src || itemIcon(r.game_id);
    if (url) out[r.name] = url;
  }
  return out;
}

/**
 * The game-extract address for one picture address, or `undefined` when the address is not one of the old sources
 * (leave it alone), or `null` when it is a skill picture the game does not have.
 * @param {string} src @param {number | null} [gameId]
 */
export function ownIconFor(src, gameId = null) {
  let m;
  if ((m = SKILL_SITE.exec(src) || SKILL_COPY.exec(src))) return skillIcon(Number(m[1])) ?? `/data/icons/skills/${m[1]}.png`;
  if ((m = ITEM_COPY.exec(src))) return itemIcon(gameId ?? m[1]) ?? itemIcon(m[1]) ?? undefined;
  if ((m = ITEM_SITE.exec(src))) return itemIcon(m[1]) ?? itemIcon(gameId) ?? undefined;
  if (gameId != null && /^\/data\/icons\/(?:cozy|meowdb|maplestory)\//.test(src)) return itemIcon(gameId) ?? undefined;
  return undefined;
}

/** Copy-on-write walk: returns the same object when nothing changed. */
export function ownIcons(value, depth = 0) {
  if (depth > 12 || value === null || typeof value !== "object" || Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) {
    let out = null;
    for (let i = 0; i < value.length; i++) { const v = ownIcons(value[i], depth + 1); if (v !== value[i]) { out ??= value.slice(); out[i] = v; } }
    return out ?? value;
  }
  let out = null;
  const gid = Number.isFinite(Number(value.game_id)) && value.game_id !== null ? Number(value.game_id) : null;
  // T34: an item row whose stored picture is empty but whose game id has a picture in the extract gets that picture (no item without an icon when the game has one)
  if (gid != null && "icon_url" in value && (value.icon_url == null || value.icon_url === "")) { const g = itemIcon(gid); if (g) { out = { ...value, icon_url: g }; } }
  for (const k of Object.keys(value)) {
    const v = (out ?? value)[k];
    let n = v;
    if (KEYS.has(k) && typeof v === "string") { const r = ownIconFor(v, gid); if (r !== undefined) n = r; }
    else if (v && typeof v === "object") n = ownIcons(v, depth + 1);
    if (n !== v) { out ??= { ...value }; out[k] = n; }
  }
  return out ?? value;
}
