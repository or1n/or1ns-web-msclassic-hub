// Names to pictures and NPC names, from the game's own tables, so pages that only hold names (crate lists, shop lines,
// recipes, scroll usage) can draw them. One read per table, kept for a minute per database.
import { existsSync } from "node:fs";
import { join } from "node:path";

const cache = new WeakMap();
const key = (s) => String(s || "").toLowerCase().trim();

function load(db, now) {
  let c = cache.get(db);
  if (c && now - c.at < 60_000) return c;
  const items = new Map(), npcs = [];
  const all = (sql) => { try { return db.prepare(sql).all(); } catch { return []; } };   // no game tables yet: no pictures
  // highest game id last wins: the same name on several pieces (male and female) gets one stable picture
  for (const r of all("SELECT game_id, name FROM game_items WHERE has_icon = 1 AND name <> '' ORDER BY game_id DESC")) items.set(key(r.name), Number(r.game_id));
  // items the client does not name the same way keep the hub's own saved picture
  const saved = new Map();
  for (const r of all("SELECT name, icon_url FROM items WHERE icon_url IS NOT NULL AND icon_url <> ''")) saved.set(key(r.name), r.icon_url);
  // an NPC name can sit on several ids: the one with a role comes first
  for (const r of all("SELECT id, name, func FROM game_npcs WHERE name <> '' ORDER BY func IS NULL, id")) npcs.push({ id: r.id, name: r.name, func: r.func || null });
  c = { at: now, items, saved, npcs };
  cache.set(db, c);
  return c;
}

/** The picture address for an item name, or null. */
export function itemPicture(db, name, now = Date.now()) {
  const c = load(db, now), k = key(name), id = c.items.get(k);
  return id != null ? `/data/icons/game/${id}.png` : c.saved.get(k) ?? null;
}
/** The game id for an item name, or null. */
export const itemGameId = (db, name, now = Date.now()) => load(db, now).items.get(key(name)) ?? null;

/**
 * A shop title as the captured page gave it ("SamArmor Seller": name and role glued) split into the two.
 * The NPC names of the game decide where the name ends; without a match, the first small letter followed by a capital does.
 * @param {string} title @param {{ id: number, name: string, func: string | null }[]} [npcs]
 * @returns {{ npc: string, role: string | null, npc_id: number | null }}
 */
export function splitShopTitle(title, npcs = []) {
  const t = String(title || "").trim();
  let best = null;
  for (const n of npcs) {
    if (!t.startsWith(n.name) || (best && n.name.length <= best.name.length)) continue;
    const rest = t.slice(n.name.length);
    if (rest === "" || (n.func && rest.trim() === n.func) || /^\s*[A-Z]/.test(rest)) best = n;
  }
  if (best) return { npc: best.name, role: t.slice(best.name.length).trim() || best.func, npc_id: best.id };
  const m = /^(.*?[a-z.])([A-Z].*)$/.exec(t);
  return m ? { npc: m[1].trim(), role: m[2].trim(), npc_id: null } : { npc: t, role: null, npc_id: null };
}

/** { npc, role, npc_id, npc_icon } for a shop title; `hasSprite(id)` says whether the NPC picture was extracted. */
export function shopKeeper(db, title, hasSprite = (_id) => false, now = Date.now()) {
  const s = splitShopTitle(title, load(db, now).npcs);
  return { ...s, npc_icon: s.npc_id != null && hasSprite(s.npc_id) ? `/data/sprites/npcs/${s.npc_id}/icon.png` : null };
}

/** The NPC shop file with name, role and pictures on every shop and a picture on every line. */
export function shopsWithPictures(db, DATA, file) {
  const has = (id) => existsSync(join(DATA, "sprites", "npcs", String(id), "icon.png"));
  if (!file.shops) return file;
  return { ...file, shops: file.shops.map((s) => ({ ...s, ...shopKeeper(db, s.title, has), items: (s.items || []).map((i) => ({ ...i, icon_url: itemPicture(db, i.name) })) })) };
}

/** Cash Shop insights with a picture on every item and crate. */
export function insightsWithPictures(db, ci) {
  return { ...ci, items: (ci.items || []).map((i) => ({ ...i, icon_url: i.game_id ? `/data/icons/game/${i.game_id}.png` : itemPicture(db, i.name) })), crates: (ci.crates || []).map((c) => ({ ...c, icon_url: itemPicture(db, c.name) })) };
}
/** Scroll usage with the scroll's picture. */
export function usageWithPictures(db, u) {
  return { ...u, scrolls: (u.scrolls || []).map((s) => ({ ...s, icon_url: itemPicture(db, s.scroll) })) };
}

const JOB_BITS = ["Warrior", "Mage", "Bowman", "Thief"];
/** The game's class mask as the hub writes it: 0 is "Any", 1 Warrior, 2 Mage, 4 Bowman, 8 Thief, joined with "/". */
export function jobName(mask) {
  if (mask === 0) return "Any";
  if (!(mask > 0 && mask < 16)) return undefined;
  return JOB_BITS.filter((_, i) => mask & (1 << i)).join("/");
}
const isEquip = (id) => id < 2_000_000;
/** Arrows, throwing stars and bullets carry a level too. */
const isAmmo = (id) => (id >= 2_060_000 && id < 2_080_000) || (id >= 2_330_000 && id < 2_340_000);

function loadItems(db, c) {
  if (c.levels) return c;
  c.levels = new Map(); c.jobs = new Map(); c.prices = new Map(); c.byHub = new Map(); c.icons = new Set(c.items.values());
  try {
    for (const r of db.prepare("SELECT game_id, req_level, req_job, price, has_icon FROM game_items").all()) {
      const id = Number(r.game_id);
      if ((isEquip(id) || isAmmo(id)) && r.req_level != null) c.levels.set(id, Number(r.req_level));
      if (isEquip(id) && r.req_job != null) c.jobs.set(id, jobName(Number(r.req_job)));
      if (Number(r.price) > 0) c.prices.set(id, Number(r.price));
      if (r.has_icon) c.icons.add(id);
    }
    for (const r of db.prepare("SELECT id, game_id FROM items WHERE game_id IS NOT NULL").all()) c.byHub.set(Number(r.id), Number(r.game_id));
  } catch { /* no game tables yet */ }
  return c;
}

/** What an NPC pays for the item, from the game's table, or null. */
export function gameNpcPrice(db, row, now = Date.now()) {
  const c = loadItems(db, load(db, now));
  return c.prices.get(Number(row.game_id ?? c.byHub.get(Number(row.id)))) ?? null;
}

/**
 * Fills an item row from the game's table (the game's level and class win over a site's), at read time (nothing is written): an equip's level and
 * class (game_items.req_level, req_job), an arrow's or star's level and a picture (data/icons/game). Rows are found by game_id, else by their hub id.
 * @template {Record<string, any>} T @param {any} db @param {T[]} rows @returns {T[]}
 */
export function fillFromGame(db, rows, now = Date.now()) {
  const c = loadItems(db, load(db, now));
  return rows.map((r) => {
    const gid = r.game_id ?? c.byHub.get(Number(r.id));
    if (gid == null) return r;
    const job = "job" in r && c.jobs.get(Number(gid)) !== r.job ? c.jobs.get(Number(gid)) : undefined;
    const level = "level" in r && c.levels.get(Number(gid)) !== r.level ? c.levels.get(Number(gid)) : undefined, icon = "icon_url" in r && !r.icon_url && c.icons.has(Number(gid)) ? `/data/icons/game/${gid}.png` : undefined;
    return level === undefined && job === undefined && icon === undefined ? r : { ...r, ...(level === undefined ? {} : { level }), ...(job === undefined ? {} : { job }), ...(icon === undefined ? {} : { icon_url: icon }) };
  });
}
/** One row, the same way (null stays null). @template {Record<string, any>} T @param {any} db @param {T} row @returns {T} */
export const fillOne = (db, row) => (row ? fillFromGame(db, [row])[0] : row);

/** The crate index with a picture on every item and crate that has one. */
export function crateIndexWithPictures(db, index) {
  if (!index?.items && !index?.crates) return index;
  const dress = (x, name) => ({ ...x, game_id: x.game_id ?? itemGameId(db, name), icon_url: itemPicture(db, name) });
  return {
    ...index,
    crates: (index.crates || []).map((c) => ({ ...dress(c, c.crate), items: (c.items || []).map((i) => ({ ...i, icon_url: i.game_id ? `/data/icons/game/${i.game_id}.png` : itemPicture(db, i.name) })) })),
    items: (index.items || []).map((i) => ({ ...i, icon_url: i.game_id ? `/data/icons/game/${i.game_id}.png` : itemPicture(db, i.name), game_id: i.game_id ?? itemGameId(db, i.name) })),
  };
}
