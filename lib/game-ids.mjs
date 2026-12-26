// The real MapleStory Classic item id (game_id) for every item, and each website's own id for it (table item_ids).
//
// Which sites use which id:
//   meowdb.com and cozy.markets  their own numbering (shared by both); meowdb's icon file is named after the game id
//   kerning.gg, meso.watch, classicrank  the game id itself
//   msclassicfashion.com         the game id (its ids are in the 1xxxxxx equip range)
// Truth for game_id: the meowdb card's icon id (unless the game names that id differently and has the item's name elsewhere), else kerning.gg's id for the exact same name. A game id found by searching
// maplestory.io by name is NOT used: GMS names differ and gave about 2,770 wrong ids.
import { txBegin, txCommit, txRollback } from "./sql.mjs";
import { ident, oneOf } from "./sql-ident.mjs";

export const ITEM_IDS_SQL = `
  CREATE TABLE IF NOT EXISTS item_ids (
    item_id INTEGER NOT NULL REFERENCES items(id) ON UPDATE CASCADE ON DELETE CASCADE,
    site    TEXT NOT NULL,          -- game, meowdb.com, cozy.markets, kerning.gg, meso.watch, classicrank, msclassicfashion.com
    site_id TEXT NOT NULL,
    name    TEXT,                   -- the item's name on that site
    checked_at TEXT NOT NULL,
    PRIMARY KEY (site, site_id)
  );
  CREATE INDEX IF NOT EXISTS item_ids_item ON item_ids(item_id);
`;

const iconId = (u) => { const m = /\/(\d{7})\.png/.exec(String(u || "")); return m ? Number(m[1]) : null; };

/** A name as the game client writes it, for exact comparison: curly quotes become straight ones, spaces are collapsed. */
export const gameName = (n) => String(n ?? "").replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/**
 * The game id each item should have: { itemId -> { game_id, how } }. One game id goes to one item only (the first claim wins;
 * the others are listed in out.conflicts). Order of trust:
 *   1. items the hub made from the game client (source 'game'): their own game id
 *   2. the meowdb card's icon id
 *   3. the game client: an item whose hub id is a game id with exactly the same name, else the one game item with exactly that name
 *   4. kerning.gg's id for the exact same name
 */
export function trueGameIds(db, { relinks = {} } = {}) {
  const out = /** @type {Map<number, { game_id: number, how: string }> & { conflicts?: any[] }} */ (new Map());
  const claim = new Map();
  out.conflicts = [];
  const blocked = new Set(Object.entries(relinks).filter(([, r]) => r?.game_id == null).map(([k]) => Number(k)));   // the owner removed these links
  const put = (id, g, how) => {
    if (!g || out.has(id) || blocked.has(id)) return;
    if (claim.has(g) && claim.get(g) !== id) { out.conflicts.push({ item_id: id, game_id: g, how, held_by: claim.get(g) }); return; }
    out.set(id, { game_id: g, how }); claim.set(g, id);
  };
  for (const [id, r] of Object.entries(relinks)) if (r?.game_id != null) put(Number(id), r.game_id, "owner relink");   // owner corrections come first
  for (const r of db.prepare("SELECT id, game_id FROM items WHERE source = 'game' AND game_id IS NOT NULL ORDER BY id").all()) put(r.id, r.game_id, "game client record");
  let game = null;
  try { game = db.prepare("SELECT game_id, name FROM game_items WHERE name <> ''").all(); } catch { /* no game tables yet */ }
  const byId = new Map((game || []).map((g) => [g.game_id, gameName(g.name)])), names = new Set(byId.values());
  for (const r of db.prepare("SELECT i.id, i.name, json_extract(c.json, '$.icon_url') AS icon FROM items i JOIN cards c ON c.item_id = i.meowdb_id ORDER BY i.id").all()) {
    const g = iconId(r.icon), own = gameName(r.name), theirs = byId.get(g);
    // a card can show another item's picture: when the game calls that id something else and has this very name elsewhere, the picture is not the id
    if (theirs != null && theirs !== own && names.has(own)) continue;
    put(r.id, g, "meowdb icon");
  }
  if (game?.length) {
    const byName = new Map();
    for (const g of game) { const k = gameName(g.name); byName.set(k, byName.has(k) ? null : g.game_id); }   // null = several game items share the name
    const rows = db.prepare("SELECT id, name FROM items ORDER BY id").all();
    for (const r of rows) if (byId.get(r.id) === gameName(r.name)) put(r.id, r.id, "game client id and name");
    for (const r of rows) put(r.id, byName.get(gameName(r.name)), "game client name");
  }
  const kerning = new Map();
  for (const r of db.prepare("SELECT ext_id, lower(name) AS n FROM external_ids WHERE source = 'kerning.gg' AND name IS NOT NULL").all()) {
    kerning.set(r.n, kerning.has(r.n) ? null : Number(r.ext_id));   // null = two kerning items share the name: not used
  }
  for (const r of db.prepare("SELECT id, lower(name) AS n FROM items ORDER BY id").all()) put(r.id, kerning.get(r.n), "kerning.gg name");
  return out;
}

/**
 * Sets every item's game_id from trueGameIds, moves meso.watch rows that were filed under the wrong item (they were matched
 * by the old, wrong game id) to the item that really has that game id, and fills item_ids. Returns counts.
 */
export function fixGameIds(db, { now = new Date().toISOString(), relinks = {} } = {}) {
  db.exec(ITEM_IDS_SQL);
  const truth = trueGameIds(db, { relinks });
  const before = new Map(db.prepare("SELECT id, game_id FROM items").all().map((r) => [r.id, r.game_id]));
  const counts = { items: before.size, set: 0, changed: 0, cleared: 0, moved: 0, dropped: 0, links: 0, conflicts: truth.conflicts?.length ?? 0 };
  txBegin(db);
  try {
    // 1) game ids: the true one, or none (a wrong id is worse than no id); clear first so no two items briefly share one
    const setG = db.prepare("UPDATE items SET game_id = ? WHERE id = ?");
    for (const [id, g] of before) {
      const t = truth.get(id)?.game_id ?? null;
      if (t === g) { if (t != null) counts.set++; continue; }
      setG.run(null, id);
    }
    for (const [id, g] of before) {
      const t = truth.get(id)?.game_id ?? null;
      if (t === g) continue;
      if (t != null) { setG.run(t, id); counts.set++; }
      if (g != null) counts[t != null ? "changed" : "cleared"]++;
    }
    // 2) meso.watch rows filed by the old game id: to the item that now holds that id, else removed (no such item here)
    const holder = new Map(db.prepare("SELECT game_id, id FROM items WHERE game_id IS NOT NULL").all().map((r) => [r.game_id, r.id]));
    const moves = [];
    for (const [id, g] of before) if (g != null && truth.get(id)?.game_id !== g) moves.push([id, holder.get(g) ?? null]);
    const plan = [
      ["sales", "sig LIKE 'mw:%'"],
      ["price_points", "source = 'meso.watch'"],
      ["daily_prices", "source IN ('meso.watch', 'mesowatch')"],
      ["listings", "scan_id IN (SELECT id FROM scans WHERE source LIKE 'meso.watch%')"],
      ["scans", "source LIKE 'meso.watch%'"],
    ];
    const PLAN_TABLES = plan.map((x) => x[0]), PLAN_WHERE = plan.map((x) => x[1]);
    // pick every row first (by rowid), then move: a row moved onto item B must not move again when B's own rows move
    const picked = plan.map(([table, where]) => [table, moves.flatMap(([from, to]) => db.prepare(`SELECT rowid AS r FROM ${ident(table, PLAN_TABLES)} WHERE item_id = ? AND ${oneOf(where, PLAN_WHERE)}`).all(from).map((x) => [x.r, to]))]);
    for (const [table, rows] of picked) {
      const mv = db.prepare(`UPDATE OR IGNORE ${ident(table, PLAN_TABLES)} SET item_id = ? WHERE rowid = ?`);
      const del = db.prepare(`DELETE FROM ${ident(table, PLAN_TABLES)} WHERE rowid = ?`);
      for (const [r, to] of rows) {
        if (to != null && db.prepare(`SELECT item_id FROM ${ident(table, PLAN_TABLES)} WHERE rowid = ?`).get(r)?.item_id !== to) {
          if (Number(mv.run(to, r).changes)) { counts.moved++; continue; }
        }
        if (table !== "scans") counts.dropped += Number(del.run(r).changes);   // no item with that game id here, or a duplicate of a row it already has
      }
    }
    counts.dropped += Number(db.prepare("DELETE FROM scans WHERE source LIKE 'meso.watch%' AND id NOT IN (SELECT scan_id FROM listings WHERE scan_id IS NOT NULL)").run().changes);
    // pictures named after a game id that is not the item's (they came from the wrong ids): cleared, so they are found again by the right id
    counts.icons = 0;
    for (const r of db.prepare("SELECT id, game_id, icon_url FROM items WHERE icon_url IS NOT NULL AND COALESCE(icon_source, '') <> 'meowdb card'").all()) {
      const g = iconId(r.icon_url);
      if (g != null && g !== r.game_id) { db.prepare("UPDATE items SET icon_url = NULL, icon_source = NULL WHERE id = ?").run(r.id); counts.icons++; }
    }
    // 3) each site's id for each item
    const link = db.prepare("INSERT INTO item_ids (item_id, site, site_id, name, checked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(site, site_id) DO UPDATE SET item_id = excluded.item_id, name = excluded.name, checked_at = excluded.checked_at");
    db.exec("DELETE FROM item_ids");
    for (const r of db.prepare("SELECT id, name, game_id, meowdb_id, source FROM items").all()) {
      if (r.game_id != null) for (const site of ["game", "meso.watch", "classicrank"]) { link.run(r.id, site, String(r.game_id), r.name, now); counts.links++; }
      if (r.meowdb_id != null) { link.run(r.id, "meowdb.com", String(r.meowdb_id), r.name, now); counts.links++; }
      link.run(r.id, "cozy.markets", String(r.id), r.name, now); counts.links++;
    }
    // ids that were merged into another item keep pointing at it (cozy.markets may still send the old id)
    try { for (const r of db.prepare("SELECT m.old_id, i.id, i.name FROM item_merges m JOIN items i ON i.id = m.new_id WHERE m.old_id NOT IN (SELECT id FROM items)").all()) { link.run(r.id, "cozy.markets", String(r.old_id), r.name, now); counts.links++; } } catch { /* no merges table */ }
    for (const r of db.prepare("SELECT e.source, e.ext_id, e.name, i.id FROM external_ids e JOIN items i ON CAST(i.game_id AS TEXT) = e.ext_id").all()) { link.run(r.id, r.source, r.ext_id, r.name, now); counts.links++; }
    txCommit(db);
  } catch (err) { txRollback(db); throw err; }
  return counts;
}

/** The hub item for a site's id ("meso.watch", "1002017"), or null. */
export const itemForSiteId = (db, site, siteId) => db.prepare("SELECT item_id FROM item_ids WHERE site = ? AND site_id = ?").get(site, String(siteId))?.item_id ?? null;
