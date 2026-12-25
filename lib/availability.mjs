// Which items are in the game files but cannot be got in the game right now (GM and test items, equipment of bosses that are not released, ...).
// The game client does not say; the sites do not either. So this is a RULE on evidence the hub already holds, with the reason kept on every item, and a short
// list of your own corrections (data/knowledge/availability.json) that always wins. Nothing is deleted: the database and the Wiki keep every item.
//   Unavailable = no market evidence (never priced, never scanned, never sold) AND no way to get it on record (no drop, shop, crafting recipe, crate or quest reward)
//                 AND it is not a cash shop item (cash items that stopped selling stay: you may hold them).
//   Strong sign (shown first): GM or test stats, a single base stat of 100 or more on an item that is not cash.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readOwnerFile, badFile } from "./owner-file.mjs";
import { questRewards } from "./quest-rewards.mjs";

const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return fallback; } };
const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The user's corrections: { available: [id or name, ...], unavailable: [id or name, ...] }. */
export const overridesFile = (DATA) => join(DATA, "knowledge", "availability.json");

/** Everything the rule needs, gathered once. @param {any} db @param {string} DATA */
export function loadEvidence(db, DATA) {
  const all = (sql) => { try { return db.prepare(sql).all(); } catch { return []; } };   // a fresh database has no game tables yet: that is "no evidence", not an error
  const ids = (sql) => new Set(all(sql).map((r) => Number(r.item_id)));
  const market = new Set([...ids("SELECT DISTINCT item_id FROM price_points"), ...ids("SELECT DISTINCT item_id FROM scans"), ...ids("SELECT DISTINCT item_id FROM sold_points"), ...ids("SELECT DISTINCT item_id FROM sales")]);
  const cards = new Map();
  for (const r of all("SELECT item_id, json FROM cards")) {
    try { const c = JSON.parse(r.json); cards.set(Number(r.item_id), { drops: (c.drops || []).length, buy: (c.buy || []).length, tags: c.tags || [], stats: c.stats || {} }); } catch { /* an unreadable card is no evidence */ }
  }
  const names = new Set();
  const shops = readJson(join(DATA, "reference", "npc-shops.json"), { shops: [] });
  for (const s of shops.shops || []) for (const it of s.items || []) names.add(key(it.name));
  const craft = readJson(join(DATA, "reference", "crafting.json"), { recipes: [] });
  for (const r of craft.recipes || []) if (r.available !== false) names.add(key(r.name));
  const crates = readJson(join(DATA, "reference", "crate-index.json"), { items: [] });
  const crateGame = new Set();
  for (const it of crates.items || []) { names.add(key(it.name)); if (it.game_id) crateGame.add(Number(it.game_id)); }
  const questGame = new Set(questRewards(db).map((r) => r.game_id));
  const cash = new Set(all("SELECT game_id FROM game_items WHERE cash = 1").map((r) => Number(r.game_id)));
  const ov = readJson(overridesFile(DATA), {});
  const norm = (a) => ({ ids: new Set((a || []).filter((x) => typeof x === "number")), names: new Set((a || []).filter((x) => typeof x === "string").map(key)) });
  return { market, cards, names, crateGame, cash, questGame, overrides: { available: norm(ov.available), unavailable: norm(ov.unavailable) } };
}

/**
 * @param {{ id: number, name: string, game_id?: number | null, meowdb_id?: number | null, usual?: number | null, lowest?: number | null, crate?: string | null, site_category?: string | null }} item
 * @param {ReturnType<typeof loadEvidence>} ev
 * @param {string} [top] the game's top category of the item ("Equip", "Use", ...), from placeOf
 * @returns {{ available: boolean, reason: string, strong: boolean, by: "you" | "rule", hide: boolean }}
 */
export function classify(item, ev, top = "") {
  const r = judge(item, ev);
  // what the apps hide: unavailable equipment (the rule is solid there), anything with a strong sign, and whatever you marked. The rest only shows in the Wiki's Unavailable tab.
  return { ...r, hide: !r.available && (top === "Equip" || r.strong || r.by === "you") };
}

/** @param {any} item @param {ReturnType<typeof loadEvidence>} ev @returns {{ available: boolean, reason: string, strong: boolean, by: "you" | "rule" }} */
function judge(item, ev) {
  const id = Number(item.id), n = key(item.name), o = ev.overrides;
  if (o.available.ids.has(id) || o.available.names.has(n)) return { available: true, reason: "marked available by you", strong: false, by: "you" };
  if (o.unavailable.ids.has(id) || o.unavailable.names.has(n)) return { available: false, reason: "marked unavailable by you", strong: true, by: "you" };
  const card = ev.cards.get(Number(item.meowdb_id ?? id)) || ev.cards.get(id);
  const tags = card?.tags || [];
  const isCash = (item.game_id != null && ev.cash.has(Number(item.game_id))) || tags.some((t) => /cash shop|not currently sold/i.test(t)) || /^cash/i.test(String(item.site_category || ""));
  if (isCash) return { available: true, reason: "cash shop item", strong: false, by: "rule" };
  const market = ev.market.has(id) || item.usual != null || item.lowest != null;
  if (market) return { available: true, reason: "has market data", strong: false, by: "rule" };
  const way = (card?.drops || 0) > 0 || (card?.buy || 0) > 0 || ev.names.has(n) || (item.game_id != null && ev.crateGame.has(Number(item.game_id))) || !!item.crate;
  if (way) return { available: true, reason: "has a drop, shop, recipe or crate", strong: false, by: "rule" };
  if (item.game_id != null && ev.questGame?.has(Number(item.game_id))) return { available: true, reason: "quest reward", strong: false, by: "rule" };
  const big = Object.entries(card?.stats || {}).find(([k, v]) => /^(str|dex|int|luk)$/.test(k) && Number(v?.value) >= 100);
  if (big) return { available: false, reason: `GM or test item (${big[0].toUpperCase()} +${big[1].value})`, strong: true, by: "rule" };
  return { available: false, reason: "no market data, no drop, shop, recipe or crate on record", strong: false, by: "rule" };
}

/** id -> classification for every item. @param {any} db @param {string} DATA @param {(row: any) => { top: string }} placeOf */
export function availabilityIndex(db, DATA, placeOf) {
  const ev = loadEvidence(db, DATA), out = new Map();
  for (const it of db.prepare("SELECT id, name, category, game_id, meowdb_id, usual, lowest, crate, site_category, site_sub FROM items").all()) out.set(Number(it.id), classify(it, ev, placeOf(it).top));
  return out;
}

let cache = { at: 0, idx: /** @type {Map<number, ReturnType<typeof classify>> | null} */ (null) };
/** The classification of every item, kept for 10 minutes (it reads the cards and some files). */
export function availability(db, DATA, placeOf, now = Date.now()) {
  if (!cache.idx || now - cache.at > 600000) cache = { at: now, idx: availabilityIndex(db, DATA, placeOf) };
  return cache.idx;
}
export const resetAvailability = () => { cache = { at: 0, idx: null }; };
/** Ids of the items the apps hide. */
export const hiddenIds = (db, DATA, placeOf) => [...availability(db, DATA, placeOf)].filter(([, v]) => v.hide).map(([id]) => id);

/** Your correction for one item: true = available, false = unavailable, null = back to the rule. Written to data/knowledge/availability.json. */
export function setOverride(DATA, id, available) {
  const f = overridesFile(DATA), { data: cur, bad } = readOwnerFile(f, {}), num = Number(id);
  if (bad) throw badFile(f);
  const strip = (a) => (Array.isArray(a) ? a : []).filter((x) => x !== num);
  const next = { available: strip(cur.available), unavailable: strip(cur.unavailable) };
  if (available === true) next.available.push(num); else if (available === false) next.unavailable.push(num);
  mkdirSync(join(DATA, "knowledge"), { recursive: true });
  writeFileSync(f + ".tmp", JSON.stringify(next, null, 1) + "\n"); renameSync(f + ".tmp", f);
  resetAvailability();
  return next;
}
