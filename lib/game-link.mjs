// The game id leads: every hub item is linked to its game_items row, every game item has one hub item, and every read or write
// finds an item through item_ids or game_id (resolveItem), so each item has exactly one record.
//   mergeDuplicateGameIds  two hub items that hold the same game id and have exactly the game's name are one item: merged
//   createMissingItems     a hub item for each game item that has none (id = the game id; 100,000,000 + game id when taken)
//   linkItemStats          item_stats.item_id (by name) and item_stats.std_stat (one name per stat: reqDex and req_dex -> req_dex)
//   installItemGuards      one item per game id (unique index) and no row that points at a missing item (triggers)
import { txBegin, txCommit, txRollback } from "./sql.mjs";
import { tbl, oneOf } from "./sql-ident.mjs";
import { relinkItem } from "./item-index.mjs";
import { categoryFor } from "./categories.mjs";
import { gameName } from "./game-ids.mjs";
import { nameKey } from "./db.mjs";
import { stdStat } from "./stat-names.mjs";
import { itemOfCanon, itemOfSource, refreshIdentity, loadIdentityInputs } from "./resolve-item.mjs";

export const ID_OFFSET = 100_000_000;   // hub id for a game item whose own id is already a different hub item's id

// Equip category by floor(game id / 10000) (the same table as tools/wz/game-rules.mjs EQUIP_CATEGORY).
const EQUIP = { 100: "Hat", 101: "Face Accessory", 102: "Eye Accessory", 103: "Earring", 104: "Top", 105: "Overall", 106: "Bottom", 107: "Shoes", 108: "Gloves",
  109: "Shield", 110: "Cape", 111: "Ring", 112: "Pendant", 113: "Belt", 114: "Medal", 130: "One-Handed Sword", 131: "One-Handed Axe", 132: "One-Handed Blunt Weapon",
  133: "Dagger", 137: "Wand", 138: "Staff", 140: "Two-Handed Sword", 141: "Two-Handed Axe", 142: "Two-Handed Blunt Weapon", 143: "Spear", 144: "Polearm", 145: "Bow",
  146: "Crossbow", 147: "Claw", 148: "Knuckle", 149: "Gun", 180: "Pet Equipment" };

/** The site category and sub category the hub uses for a game item. */
export function placeOfGame(g) {
  const p = Math.floor(g.game_id / 10000);
  if (g.kind === "Eqp") return { site_category: g.cash ? "Cash" : "Equip", site_sub: EQUIP[p] ?? (g.slot || null) };
  if (g.kind === "Consume") return { site_category: "Use", site_sub: p === 204 ? "Scroll" : p === 207 ? "Throwing Star" : p === 233 ? "Bullet" : p === 206 ? "Arrow" : p === 200 ? "Potion" : null };
  if (g.kind === "Ins") return { site_category: "Setup", site_sub: null };
  if (g.kind === "Etc") return { site_category: "Etc", site_sub: null };
  if (g.kind === "Cash" || g.kind === "Pet") return { site_category: "Cash", site_sub: g.kind === "Pet" ? "Pet" : null };
  return { site_category: "Other", site_sub: g.kind || null };
}

/**
 * Hub items that share a game id. When every one of them has exactly the game's name (curly and straight quotes count as the same),
 * they are one item: merged into the keeper (a cozy.markets/meowdb id below 1,000,000 first, else the item whose id is the game id,
 * else the lowest id). Anything else is reported, not guessed. Returns { merged: [...], ambiguous: [...] }.
 */
export function mergeDuplicateGameIds(db) {
  const out = { merged: [], ambiguous: [] };
  let gameNames;
  try { gameNames = new Map(db.prepare("SELECT game_id, name FROM game_items").all().map((r) => [r.game_id, r.name])); } catch { return out; }
  // groups: items that hold the same game id, plus "twins": an item without a game id whose name is exactly the name of the one
  // game item with that name, while another item with that same name holds its id (a duplicate whose game id was already cleared)
  const groups = new Map();
  for (const r of db.prepare("SELECT game_id FROM items WHERE game_id IS NOT NULL GROUP BY game_id HAVING COUNT(*) > 1").all()) groups.set(r.game_id, db.prepare("SELECT id, name, category, site_category, site_sub FROM items WHERE game_id = ? ORDER BY id").all(r.game_id));
  const uniqueName = new Map();
  for (const [g, n] of gameNames) if (n) { const k = gameName(n); uniqueName.set(k, uniqueName.has(k) ? null : g); }
  const holders = new Map(db.prepare("SELECT id, name, category, site_category, site_sub, game_id FROM items WHERE game_id IS NOT NULL").all().map((r) => [r.game_id, r]));
  for (const r of db.prepare("SELECT id, name, category, site_category, site_sub FROM items WHERE game_id IS NULL ORDER BY id").all()) {
    const g = uniqueName.get(gameName(r.name)); const h = g != null ? holders.get(g) : null;
    if (!h || gameName(h.name) !== gameName(r.name)) continue;
    const list = groups.get(g) || [h]; list.push(r); groups.set(g, list.sort((a, b) => a.id - b.id));
  }
  if (!groups.size) return out;
  db.exec("PRAGMA foreign_keys = OFF"); txBegin(db);
  try {
    for (const [game_id, rows] of groups) {
      const gname = gameNames.get(game_id);
      const exact = rows.filter((r) => gname != null && gameName(r.name) === gameName(gname));
      if (gname == null || exact.length !== rows.length) {
        out.ambiguous.push({ game_id, game_name: gname ?? null, items: rows.map((r) => ({ id: r.id, name: r.name })), why: gname == null ? "game id not in this client" : "names differ from the game name" });
        continue;
      }
      const keeper = rows.find((r) => r.id < 1_000_000) || rows.find((r) => r.id === game_id) || rows[0];
      for (const r of rows) {
        if (r.id === keeper.id) continue;
        // a better place than "Other" from the item that goes
        if (keeper.category === "Other" && r.category && r.category !== "Other") db.prepare("UPDATE items SET category = ? WHERE id = ?").run(r.category, keeper.id);
        if ((!keeper.site_category || keeper.site_category === "Other") && r.site_category) db.prepare("UPDATE items SET site_category = ? WHERE id = ?").run(r.site_category, keeper.id);
        db.prepare("UPDATE items SET game_id = NULL WHERE id = ?").run(r.id);   // the merge fills the keeper's empty fields: never a second copy of the game id
        relinkItem(db, r.id, keeper.id, true);
        out.merged.push({ game_id, name: gname, kept: keeper.id, merged: r.id });
      }
      db.prepare("UPDATE items SET name = ?, game_id = ? WHERE id = ?").run(gname, game_id, keeper.id);   // the game's own spelling
    }
    txCommit(db);
  } catch (e) { txRollback(db); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
  return out;
}

/**
 * A hub item for every game item that no hub item holds. Skipped (and reported): a game name that an unlinked hub item also has
 * (the two may be the same item; linking them by hand beats a second record). Returns { created, skipped: [...] }.
 */
export function createMissingItems(db, { now = new Date().toISOString() } = {}) {
  const out = { created: 0, offset: 0, skipped: [] };
  let game;
  try { game = db.prepare("SELECT g.game_id, g.name, g.kind, g.cash, g.slot, g.req_level FROM game_items g LEFT JOIN items i ON i.game_id = g.game_id WHERE i.id IS NULL ORDER BY g.game_id").all(); } catch { return out; }
  if (!game.length) return out;
  const unlinked = new Map();
  for (const r of db.prepare("SELECT id, name FROM items WHERE game_id IS NULL").all()) { const k = gameName(r.name); (unlinked.get(k) || unlinked.set(k, []).get(k)).push(r.id); }
  const taken = db.prepare("SELECT 1 FROM items WHERE id = ?");
  const ins = db.prepare(`INSERT INTO items (id, name, category, site_category, site_sub, source, level, game_id, updated_at) VALUES (?, ?, ?, ?, ?, 'game', ?, ?, ?)`);
  txBegin(db);
  try {
    for (const g of game) {
      if (!g.name) continue;   // the game's unnamed rows (picture slots, meso piles) are not items: no "(no name) 100000" records
      if (g.name && unlinked.has(gameName(g.name))) { out.skipped.push({ game_id: g.game_id, name: g.name, hub_items: unlinked.get(gameName(g.name)) }); continue; }
      const place = placeOfGame(g);
      const name = g.name || `(no name) ${g.game_id}`;
      let id = g.game_id;
      if (taken.get(id)) { id = ID_OFFSET + g.game_id; out.offset++; }
      if (taken.get(id)) { out.skipped.push({ game_id: g.game_id, name, why: "hub id taken" }); continue; }
      const category = categoryFor({ siteCategory: place.site_category, siteSub: place.site_sub, name });
      ins.run(id, name, category, place.site_category, place.site_sub, g.req_level || null, g.game_id, now);
      out.created++;
    }
    txCommit(db);
  } catch (e) { txRollback(db); throw e; }
  return out;
}

export { stdStat } from "./stat-names.mjs";

/** Fills item_stats.item_id (from the name key, or the "#id" key of shared names) and std_stat. Returns { linked, unlinked }. */
export function linkItemStats(db) {
  const cols = db.prepare("PRAGMA table_info(item_stats)").all().map((c) => c.name);
  if (!cols.includes("item_id")) db.exec("ALTER TABLE item_stats ADD COLUMN item_id INTEGER");
  if (!cols.includes("std_stat")) db.exec("ALTER TABLE item_stats ADD COLUMN std_stat TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS item_stats_item ON item_stats(item_id) WHERE item_id IS NOT NULL");
  const byKey = new Map();
  for (const r of db.prepare("SELECT id, name FROM items").all()) { const k = nameKey(r.name); byKey.set(k, byKey.has(k) ? null : r.id); }
  const exists = new Set(db.prepare("SELECT id FROM items").all().map((r) => r.id));
  const rows = db.prepare("SELECT rowid AS r, name_key, stat, item_id, std_stat FROM item_stats").all();
  const up = db.prepare("UPDATE item_stats SET item_id = ?, std_stat = ? WHERE rowid = ?");
  const out = { linked: 0, unlinked: 0 };
  txBegin(db);
  try {
    for (const r of rows) {
      const hash = /#(\d+)$/.exec(r.name_key);
      let id = hash ? Number(hash[1]) : byKey.get(r.name_key) ?? null;
      if (id != null && !exists.has(id)) id = null;
      const std = stdStat(r.stat);
      if (id) out.linked++; else out.unlinked++;
      if (id !== r.item_id || std !== r.std_stat) up.run(id, std, r.r);
    }
    txCommit(db);
  } catch (e) { txRollback(db); throw e; }
  return out;
}

// Tables that point at items.id without a foreign key. A rebuild with REFERENCES would need every one of these (up to 226,000
// rows) copied while the hub and the extension write through a second connection; these triggers give the same promise
// (no row for a missing item, on insert and on update) without the rebuild. Deletes of items are covered by orphanCheck().
export const ITEM_REF_TABLES = ["sales", "market_snapshots", "daily_prices", "item_aliases", "listing_flags"];

/** One game id per item (unique index) and item-reference triggers. Returns { unique: bool, why? }. */
export function installItemGuards(db) {
  const have = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
  for (const t of ITEM_REF_TABLES) {
    if (!have.has(t)) continue;   // made later by its own module (item_aliases); guarded on the next start
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${oneOf(t, ITEM_REF_TABLES)}_item_ins BEFORE INSERT ON ${oneOf(t, ITEM_REF_TABLES)} WHEN NOT EXISTS (SELECT 1 FROM items WHERE id = NEW.item_id)
      BEGIN SELECT RAISE(ABORT, '${oneOf(t, ITEM_REF_TABLES)}: no item with this id'); END;`);
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${oneOf(t, ITEM_REF_TABLES)}_item_upd BEFORE UPDATE OF item_id ON ${oneOf(t, ITEM_REF_TABLES)} WHEN NOT EXISTS (SELECT 1 FROM items WHERE id = NEW.item_id)
      BEGIN SELECT RAISE(ABORT, '${oneOf(t, ITEM_REF_TABLES)}: no item with this id'); END;`);
  }
  const dup = db.prepare("SELECT COUNT(*) AS n FROM (SELECT game_id FROM items WHERE game_id IS NOT NULL GROUP BY game_id HAVING COUNT(*) > 1)").get().n;
  if (dup) return { unique: false, why: `${dup} game ids are still held by more than one item` };
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS items_game_unique ON items(game_id) WHERE game_id IS NOT NULL");
  return { unique: true };
}

/** Rows that point at an item that does not exist, per table (should all be 0), and hub game ids missing from the client. */
export function orphanCheck(db) {
  const out = {};
  for (const t of [...ITEM_REF_TABLES, "listings", "price_points", "scans", "item_ids", "item_facts"]) {
    try { out[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${tbl(db, t)} WHERE item_id NOT IN (SELECT id FROM items)`).get().n; } catch { /* table missing */ }
  }
  try { out.cards_without_item = db.prepare("SELECT COUNT(*) AS n FROM cards WHERE item_id NOT IN (SELECT meowdb_id FROM items WHERE meowdb_id IS NOT NULL)").get().n; } catch { /* no cards */ }
  try { out.game_ids_not_in_client = db.prepare("SELECT COUNT(*) AS n FROM items WHERE game_id IS NOT NULL AND game_id NOT IN (SELECT game_id FROM game_items)").get().n; } catch { /* no game tables */ }
  return out;
}

/**
 * The one hub item for any id: { site, id } through item_ids, { game } through items.game_id (then item_ids 'game'),
 * { hub } as is when it exists, else { name } when exactly one item has it. Returns the hub id or null.
 */
export function resolveItem(db, { site = null, id = null, game = null, hub = null, name = null } = {}) {
  if (hub != null && db.prepare("SELECT 1 FROM items WHERE id = ?").get(Number(hub))) return Number(hub);
  if (game != null && Number.isFinite(Number(game))) {
    const c = itemOfCanon(db, game); if (c != null) return c;   // C4: the canonical id (the game id) answers first
    const r = db.prepare("SELECT id FROM items WHERE game_id = ? ORDER BY id LIMIT 1").get(Number(game)) || db.prepare("SELECT item_id AS id FROM item_ids WHERE site = 'game' AND site_id = ?").get(String(Number(game)));
    if (r) return r.id;
  }
  if (site && id != null) {
    const cs = itemOfSource(db, site, id); if (cs != null) return cs;
    const r = db.prepare("SELECT item_id FROM item_ids WHERE site = ? AND site_id = ?").get(site, String(id));
    if (r) return r.item_id;
    if (site === "cozy.markets" && db.prepare("SELECT 1 FROM items WHERE id = ?").get(Number(id))) return Number(id);
    if (["meso.watch", "classicrank", "kerning.gg", "msclassicfashion.com", "game"].includes(site)) return resolveItem(db, { game: id });
    if (site === "meowdb.com") { const m = db.prepare("SELECT id FROM items WHERE meowdb_id = ? ORDER BY id LIMIT 1").get(Number(id)); if (m) return m.id; }
  }
  if (name) {
    const rows = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) LIMIT 2").all(gameName(name));
    if (rows.length === 1) return rows[0].id;
  }
  return null;
}

/** The whole linking pass, in order, for hub start and the import script. */
/** @param {any} db @param {{ now?: string, fixGameIds?: any, dataDir?: string | null }} [opts] */
export function linkGame(db, { now = new Date().toISOString(), fixGameIds, dataDir = null } = {}) {
  const merged = mergeDuplicateGameIds(db);
  const relinks = dataDir ? loadIdentityInputs(dataDir).relinks : {};   // the owner's corrections (item-identity.json _relink) win over every guess below
  const fix1 = fixGameIds ? fixGameIds(db, { now, relinks }) : null;
  const created = createMissingItems(db, { now });
  const fix2 = fixGameIds && created.created ? fixGameIds(db, { now, relinks }) : null;
  // a wrong id just cleared can leave two records of one item (same name, one holds the id): merged in this same pass
  if (fix1?.cleared) { const again = mergeDuplicateGameIds(db); merged.merged.push(...again.merged); }
  const stats = linkItemStats(db);
  const guards = installItemGuards(db);
  let identity = null;
  try { identity = refreshIdentity(db, dataDir, { now }); } catch (e) { console.warn("[game] identity layer not updated:", /** @type {any} */ (e)?.message); }
  return { merged, fix: fix2 || fix1, created, stats, guards, orphans: orphanCheck(db), identity: identity ? { canon: identity.canon, sources: identity.sources, ambiguous: identity.report.ambiguous, unresolved: identity.report.unresolved } : null };
}
