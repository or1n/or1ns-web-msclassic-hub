// Items that are not items: a number that was read as one ("(no name) 100000", the game's unnamed rows) and the words of a site's menus
// ("Ad preferences", "Tier List", "EN" ...) that a page scan took for item names. Plus male and female pieces that never got their game ids.
// Pure on a database handle; the start-up job (server.mjs) takes a backup copy first.

import { addAlias, ensureAliases } from "./aliases.mjs";
import { tbl, tableInfo, idents } from "./sql-ident.mjs";
const MENU_WORDS = ["a cozy fan database kept by a little cat family: the dad, the mom, and baby nia. say hi on our discord.", "ad preferences", "add", "browse all", "builds",
  "business", "classes", "crafting", "credits", "en", "english", "events", "guides", "items", "looking for a specific item by stat, level range, or class requirement? use the searchable item database.",
  "maplestory classic", "maps", "monsters", "npcs", "news", "prices", "privacy", "quests", "report bug", "report content", "reuse", "security", "shops", "terms", "tier list", "members archive", "·"];
const MENU = new Set(MENU_WORDS);
/** True for a name no real item has: an unnamed game row, or a word from a site's page chrome. */
export const isJunkName = (name) => { const n = String(name ?? "").trim().toLowerCase(); return !n || /^\(no name\) \d+$/.test(n) || MENU.has(n); };

/** Tables that point at an item (any column called item_id, or the sales/listings tables), except items itself. */
function referencing(db) {
  const out = [];
  for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (t.name === "items" || t.name === "item_ids") continue;   // item_ids only maps a site's id to the item: it goes with the item
    try { if (tableInfo(db, t.name).some((c) => c.name === "item_id")) out.push(t.name); } catch { /* skip */ }
  }
  return out;
}

/** Deletes junk items that nothing refers to; the ones with prices, listings or cards are kept and reported. Returns { deleted, kept: [{ id, name }] }. */
export function cleanupJunkItems(db, { dry = false } = {}) {
  const tables = referencing(db), out = { deleted: 0, kept: [] };
  const used = tables.map((t) => db.prepare(`SELECT 1 FROM ${tbl(db, t)} WHERE item_id = ? LIMIT 1`));
  const del = db.prepare("DELETE FROM items WHERE id = ?"), delIds = (() => { try { return db.prepare("DELETE FROM item_ids WHERE item_id = ?"); } catch { return null; } })();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of db.prepare("SELECT id, name FROM items").all()) {
      if (!isJunkName(r.name)) continue;
      if (used.some((q) => q.get(r.id))) { out.kept.push({ id: r.id, name: r.name }); continue; }
      if (!dry) { delIds?.run(r.id); del.run(r.id); }
      out.deleted++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
  return out;
}

/**
 * Hub items without a game id whose exact name belongs to several game items (the male and the female piece): when there are as many hub items as
 * game items (and no game item is held yet), the lower ids pair with the lower game ids, which is how both lists are numbered. Returns { linked }.
 */
export function linkNamePairs(db, { dry = false } = {}) {
  const out = { linked: 0 };
  let game;
  try { game = db.prepare("SELECT g.game_id, g.name FROM game_items g LEFT JOIN items i ON i.game_id = g.game_id WHERE i.id IS NULL AND g.name IS NOT NULL ORDER BY g.game_id").all(); } catch { return out; }
  const gBy = new Map(); for (const g of game) { const k = g.name.toLowerCase(); gBy.set(k, [...(gBy.get(k) || []), g.game_id]); }
  const hBy = new Map(); for (const r of db.prepare("SELECT id, name FROM items WHERE game_id IS NULL ORDER BY id").all()) { const k = String(r.name).toLowerCase(); hBy.set(k, [...(hBy.get(k) || []), r.id]); }
  const up = db.prepare("UPDATE items SET game_id = ? WHERE id = ? AND game_id IS NULL");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [k, ids] of hBy) { const gs = gBy.get(k); if (gs && gs.length === ids.length && ids.length > 1) ids.forEach((id, i) => { out.linked += dry ? 1 : up.run(gs[i], id).changes; }); }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/**
 * The sites add "(Alt)" or "(Test)" to a name when the game has two items with it. Each such item with no known game id (or one that is
 * not in the game files) is tied to the right item of that name:
 *   1. a game item with the base name that no hub item holds yet (exactly one): that is its game id;
 *   2. else the one hub item with the base name (no listings of its own on the alt): the alt is merged into it (item_merges keeps old ids working).
 * An (Alt) item already tied to a game item takes the game's own name (the label is the site's), when no other hub item has that name; the
 * site's spelling is kept as an alias. Anything unclear is left alone and reported. Returns { linked, merged, renamed, left: [{ id, name }] }.
 */
export function linkAltItems(db, relink, { dry = false } = {}) {
  const out = { linked: 0, merged: 0, renamed: 0, left: [] };
  const plain = (s) => String(s).toLowerCase().replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'"), gameById = new Map();
  const alts = db.prepare("SELECT id, name, game_id, listings FROM items WHERE name LIKE '% (Alt)' OR name LIKE '% (Test)'").all();
  let held, gameByName = new Map(), known = new Set();
  try {
    held = new Set(db.prepare("SELECT game_id FROM items WHERE game_id IS NOT NULL").all().map((r) => r.game_id));
    for (const g of db.prepare("SELECT game_id, name FROM game_items WHERE name IS NOT NULL").all()) { known.add(g.game_id); gameById.set(g.game_id, g.name); const k = g.name.toLowerCase(); gameByName.set(k, [...(gameByName.get(k) || []), g.game_id]); }
  } catch { return out; }
  const hubBy = (k) => db.prepare("SELECT id FROM items WHERE LOWER(name) = ? AND name NOT LIKE '% (Alt)' AND name NOT LIKE '% (Test)'").all(k).map((r) => r.id);
  ensureAliases(db);
  db.exec("PRAGMA foreign_keys = OFF"); db.exec("BEGIN IMMEDIATE");
  try {
    for (const a of alts) {
      const base = a.name.replace(/ \((Alt|Test)\)$/, ""), k = base.toLowerCase();
      if (a.game_id != null && known.has(a.game_id)) {   // already tied to a game item: its name is the game's
        const real = gameById.get(a.game_id);
        if (/ \(Alt\)$/.test(a.name) && plain(real) === plain(base) && !hubBy(k).length && !hubBy(real.toLowerCase()).length) {
          if (!dry) { db.prepare("UPDATE items SET name = ? WHERE id = ?").run(real, a.id); addAlias(db, a.id, a.name, "site label"); }
          out.renamed++;
        }
        continue;
      }
      const free = (gameByName.get(k) || []).filter((g) => !held.has(g));
      if (free.length === 1) { if (!dry) { db.prepare("UPDATE items SET game_id = NULL WHERE id = ?").run(a.id); db.prepare("UPDATE items SET game_id = ?, name = ? WHERE id = ?").run(free[0], base, a.id); } held.add(free[0]); out.linked++; continue; }
      const hubs = hubBy(k);
      if (hubs.length === 1 && !(a.listings > 0)) { if (!dry) { db.prepare("UPDATE items SET game_id = NULL WHERE id = ?").run(a.id); relink(db, a.id, hubs[0], true); } out.merged++; continue; }
      out.left.push({ id: a.id, name: a.name });
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/**
 * Items whose game id is not in the game files (the sites list them, the client does not), and items with no game id whose name the game does not have, are removed with every row that hangs on them.
 * `archive(rows)` is called first with everything that goes ({ items, rows: { table: [...] } }), so it can be written to a file and put back.
 * Safe-guarded: nothing happens unless the game files are loaded (4,000+ items). Returns { removed, rows }.
 */
/** Every column of a table, named (the archive keeps whole rows, so the columns are listed, never wildcarded). */
const colsOf = (db, table) => { const n = tableInfo(db, table).map((c) => c.name); return idents(n, n); };
export function removeNonGameItems(db, archive, { dry = false } = {}) {
  const out = { removed: 0, rows: 0 };
  let n = 0; try { n = Number(db.prepare("SELECT COUNT(*) AS n FROM game_items").get().n); } catch { return out; }
  if (n < 4000) return out;
  const bad = db.prepare(`SELECT ${colsOf(db, "items")} FROM items WHERE game_id IS NOT NULL AND game_id NOT IN (SELECT game_id FROM game_items)`).all();
  // and the ones with no game id at all whose name the game does not have (a site's own name for something)
  const names = gameNameSet(db);
  for (const r of db.prepare(`SELECT ${colsOf(db, "items")} FROM items WHERE game_id IS NULL`).all()) if (!inGameFiles(names, r)) bad.push(r);
  if (!bad.length) return out;
  if (dry) return { ...out, removed: bad.length };
  const tables = []; for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (t.name === "items") continue;
    try { if (tableInfo(db, t.name).some((c) => c.name === "item_id")) tables.push(t.name); } catch { /* skip */ }
  }
  const rows = {}; for (const t of tables) { const q = db.prepare(`SELECT ${colsOf(db, t)} FROM ${tbl(db, t)} WHERE item_id = ?`); for (const b of bad) { const r = q.all(b.id); if (r.length) (rows[t] ||= []).push(...r); } }
  archive({ items: bad, rows });
  db.exec("PRAGMA foreign_keys = OFF"); db.exec("BEGIN IMMEDIATE");
  try {
    for (const t of tables) { const d = db.prepare(`DELETE FROM ${tbl(db, t)} WHERE item_id = ?`); for (const b of bad) out.rows += Number(d.run(b.id).changes); }
    const di = db.prepare("DELETE FROM items WHERE id = ?"); for (const b of bad) { di.run(b.id); out.removed++; }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
  return out;
}

/** True when one of the passes above would change something: only then is the backup copy worth taking. Reads only. */
export const tidyNeeded = (db) => cleanupJunkItems(db, { dry: true }).deleted > 0 || linkNamePairs(db, { dry: true }).linked > 0
  || Object.values(linkAltItems(db, null, { dry: true })).some((v) => typeof v === "number" && v > 0) || removeNonGameItems(db, null, { dry: true }).removed > 0;

/** Spellings the sites use that differ from the game files (matched on the lower-case name, before punctuation is dropped). */
export const NAME_ALIASES = [["celeberation", "celebration"], ["pajama bottom", "pajama bottoms"], ["roll-up jean", "rolled-up jeans"], ["bride's veil", "bridal veil"]];
/** One lookup key per name: case, punctuation, the sites' (Alt)/(Test)/(M)/(F)/(REG)/(VIP) suffixes, "for Transformation" and known spelling aliases ignored. */
export const nameKey = (s) => {
  let n = String(s ?? "").toLowerCase();
  for (const [a, b] of NAME_ALIASES) n = n.replace(a, b);
  n = n.replace(/( \((alt|test|m|f|reg|vip)\))+$/, "").replace(/ for transformation$/, "");
  return n.replace(/[^a-z0-9]/g, "");
};
const key = nameKey;
/** The name to show: the sites' "(Test)" marker is left out. Display only; the stored name, lookups and aliases keep it. */
export const displayName = (s) => String(s ?? "").replace(/^\(\s*test\s*\)\s+|\s+\(\s*test\s*\)$/gi, "");
/** Name keys the owner pointed at a game item (Different spelling); the resolver treats them as game names. */
let aliasKeys = new Set();
export const setAliasKeys = (names) => { aliasKeys = new Set([...names].map(key)); };
/** The game files' item names as a lookup (spelling, quotes and the sites' (Alt)/(Test) suffix ignored), or null when the game files are not loaded (then nothing is refused). */
export function gameNameSet(db) {
  try {
    if (Number(db.prepare("SELECT COUNT(*) AS n FROM game_items").get().n) < 4000) return null;
    return new Set([...db.prepare("SELECT name FROM game_items WHERE name IS NOT NULL").all().map((r) => key(r.name)), ...aliasKeys]);
  } catch { return null; }
}
/** True when a new item may be created: the game files are not loaded, or the game has an item of that name. The game files are the truth about what an item is. */
export const inGameFiles = (names, item) => !names || names.has(key(item?.name));
