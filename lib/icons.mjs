// Finds the game id and a picture for every item that has none, by exact name on maplestory.io (the game's own item list), and saves the picture
// next to the other icons (data/icons/maplestory/<gameId>.png) so every app can show it without asking the internet again.
import { mkdir, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
const API = "https://maplestory.io/api/GMS";
const VERSIONS = ["255", "83"];                       // newest first: Classic World cash items are newer than v83
const exists = (f) => access(f).then(() => true, () => false);
// Classic crafting materials whose names differ from the game files (v83 ids: ores 4010xxx, plates 4011xxx, jewels 4021xxx).
const ALIAS = {
  "bronze ore": 4010000, "iron ore": 4010001, "steel ore": 4010001, "mithril ore": 4010002, "adamantium ore": 4010003, "silver ore": 4010004, "orihalcon ore": 4010005, "gold ore": 4010006,
  "bronze ingot": 4011000, "iron ingot": 4011001, "steel ingot": 4011001, "mithril ingot": 4011002, "adamantium ingot": 4011003, "silver ingot": 4011004, "orihalcon ingot": 4011005, "gold ingot": 4011006,
  "garnet": 4021000, "amethyst": 4021001, "aquamarine": 4021002, "emerald": 4021003, "opal": 4021004, "sapphire": 4021005, "topaz": 4021006, "diamond": 4021007, "black crystal": 4021008,
  "iron burgonet helm": 1002005, "screw": 4003000, "processed wood": 4003001,
};
async function find(name) {
  const alias = ALIAS[String(name).toLowerCase()];
  if (alias) return { id: alias, version: "83" };
  // MSClassic variants ("Red Potion (Alt)", "Husky (Alt)") share the original's picture
  const plain = String(name).replace(/\s*\((alt|old|new|event)\)\s*$/i, "").trim();
  if (plain !== name) return find(plain);
  // A rate limit or a time-out is not "no such name": it is retried with a growing pause, and when it still fails the item stays
  // un-tried (thrown) so a later run asks again. Only a clean answer without the name counts as "not found".
  let errors = 0;
  for (const v of VERSIONS) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await fetch(`${API}/${v}/item?searchFor=${encodeURIComponent(name)}&count=200`, { signal: AbortSignal.timeout(20000) });
        if (r.status === 429 || r.status >= 500) throw new Error("HTTP " + r.status);
        if (!r.ok) break;
        const want = name.toLowerCase().replace(/\s+/g, " ").trim();
        const hit = (await r.json()).find((x) => String(x.name).toLowerCase().replace(/\s+/g, " ").trim() === want);
        if (hit) return { id: hit.id, version: v };
        break;
      } catch { if (attempt === 3) errors++; else await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt)); }
    }
  }
  if (errors) throw new Error("maplestory.io did not answer");
  return null;
}
// Icons for names that have no items row (crafting ores, ingots ...): a small name -> url cache in data/icons/names.json.
import { readFileSync, writeFileSync } from "node:fs";
let nameCache = null, nameBusy = false;
const cacheFile = (DATA) => join(DATA, "icons", "names.json");
export function iconByName(DATA, name) {
  if (!nameCache) { try { nameCache = JSON.parse(readFileSync(cacheFile(DATA), "utf8")); } catch { nameCache = {}; } }
  return nameCache[String(name).toLowerCase()] ?? undefined;   // undefined = never tried, null = no match
}
export async function resolveNames(DATA, names) {
  iconByName(DATA, "");
  const todo = [...new Set(names.map((n) => String(n).toLowerCase()))].filter((n) => n && !(n in nameCache));
  if (!todo.length || nameBusy) return 0;
  nameBusy = true;
  const dir = join(DATA, "icons", "maplestory"); await mkdir(dir, { recursive: true });
  try {
    for (const n of todo) {
      let hit; try { hit = await find(n); } catch { continue; }   // no answer: ask again next time
      if (!hit) { nameCache[n] = null; continue; }
      const file = join(dir, hit.id + ".png");
      try {
        if (!(await exists(file))) {
          const res = await fetch(`${API}/${hit.version}/item/${hit.id}/icon`, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) { nameCache[n] = `https://cdn.meowdb.com/icons/${hit.id}.png`; continue; }
          await writeFile(file, Buffer.from(await res.arrayBuffer()));
        }
        nameCache[n] = `/data/icons/maplestory/${hit.id}.png`;
      } catch { nameCache[n] = `https://cdn.meowdb.com/icons/${hit.id}.png`; }
    }
  } finally { writeFileSync(cacheFile(DATA), JSON.stringify(nameCache)); nameBusy = false; }
  return todo.length;
}

export async function resolveIcons(db, DATA, { limit = 150, only = null, ids = null, onItem = null } = {}) {
  const dir = join(DATA, "icons", "maplestory"); await mkdir(dir, { recursive: true });
  const base = "SELECT id, name, game_id FROM items WHERE (icon_url IS NULL OR icon_url = '')";
  const one = db.prepare(base + " AND id = ?");
  const rows = only ? one.all(only)
    : Array.isArray(ids) ? ids.slice(0, limit).flatMap((i) => one.all(Number(i)))
    : db.prepare(base + " AND (icon_source IS NULL OR icon_source NOT LIKE 'missing:%') ORDER BY (site_category = 'Equip') DESC, id LIMIT ?").all(limit);
  const miss = db.prepare("UPDATE items SET icon_source = 'missing:maplestory.io' WHERE id = ?");
  let found = 0, missed = 0, meowdb = 0;
  // (gameId, url, source, id): the game id only names the picture; it is never written here (lib/game-ids.mjs owns game_id)
  const upd = db.prepare("UPDATE items SET icon_url = ?2, icon_source = ?3 WHERE id = ?4 AND ?1 IS NOT NULL");
  // meowdb's picture of the same game id: the browser loads it directly (meowdb refuses server-side downloads).
  const viaMeowdb = (r, gameId) => { upd.run(gameId, `https://cdn.meowdb.com/icons/${gameId}.png`, "meowdb", r.id); meowdb++; found++; };
  const queue = [...rows];
  // a saved meowdb card already names the picture: use it first (no lookup by name needed)
  const cardIcon = db.prepare("SELECT c.json FROM cards c JOIN items i ON c.item_id = COALESCE(i.meowdb_id, i.id) WHERE i.id = ? LIMIT 1");
  const fromCard = (r) => { try { const j = JSON.parse(cardIcon.get(r.id)?.json || "null"); return j?.icon_url || null; } catch { return null; } };
  const setUrl = db.prepare("UPDATE items SET icon_url = ?, icon_source = 'meowdb card' WHERE id = ?");
  // one item: the meowdb card picture, else maplestory.io by game id or exact name, else meowdb by game id
  const doOne = async (r) => {
      const cu = fromCard(r); if (cu) { setUrl.run(cu, r.id); found++; meowdb++; return "meowdb card"; }
      // only by the item's real Classic id: a maplestory.io name search finds newer-GMS ids and pictures, not Classic ones
      const hit = r.game_id ? { id: r.game_id, version: "255" } : null;
      if (!hit) { missed++; miss.run(r.id); return null; }
      // MSClassic's own picture first: kept here already, else meowdb's link (the browser loads it, the extension keeps a copy later)
      if (await exists(join(dir, "..", "meowdb", hit.id + ".png"))) { upd.run(hit.id, `/data/icons/meowdb/${hit.id}.png`, "meowdb", r.id); found++; meowdb++; return "meowdb"; }
      const file = join(dir, hit.id + ".png");
      try {
        if (!(await exists(file))) {
          let res = await fetch(`${API}/${hit.version}/item/${hit.id}/icon`, { signal: AbortSignal.timeout(15000) });
          if (!res.ok && hit.version !== "83") res = await fetch(`${API}/83/item/${hit.id}/icon`, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) { viaMeowdb(r, hit.id); return "meowdb"; }
          await writeFile(file, Buffer.from(await res.arrayBuffer()));
        }
        upd.run(hit.id, `/data/icons/maplestory/${hit.id}.png`, "maplestory.io", r.id); found++; return "maplestory.io";
      } catch { viaMeowdb(r, hit.id); return "meowdb"; }
  };
  let done = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {   // 4 at once: 8 drew rate limits from maplestory.io
    for (let r; (r = queue.shift()); ) {
      let src = null; try { src = await doOne(r); } catch { /* counted as not found */ }
      done++; onItem?.({ done, of: rows.length, id: r.id, name: r.name, source: src, found, missed });
    }
  }));
  const left = db.prepare("SELECT COUNT(*) AS n FROM items WHERE icon_url IS NULL OR icon_url = ''").get().n;
  const total = db.prepare("SELECT COUNT(*) AS n FROM items").get().n;
  return { tried: rows.length, found, meowdb, missed, left, total, noName: db.prepare("SELECT COUNT(*) AS n FROM items WHERE (icon_url IS NULL OR icon_url = '') AND icon_source LIKE 'missing:%'").get().n };
}
