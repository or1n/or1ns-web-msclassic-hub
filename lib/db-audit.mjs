// Database link audit: every row that names an item must reach the right hub item.
// auditLinks(db) only reads; fixLinks(db) repairs the safe cases in one transaction and returns what it changed.

import { tbl, tableInfo } from "./sql-ident.mjs";

/** Every table with an item_id column: each holds hub item ids (items.id), and may be NULL for name-only rows. */
export const hubIdTables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  .map((r) => String(r.name)).filter((t) => t !== "items" && tableInfo(db, t).some((c) => c.name === "item_id"));

/** Sites whose ids are game (client) ids, so item_ids.site_id must equal the item's game_id. */
export const GAME_ID_SITES = ["game", "meso.watch", "classicrank", "kerning.gg", "msclassicfashion.com"];

const has = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const n = (db, sql, ...a) => db.prepare(sql).get(...a).n;
const some = (db, sql, ...a) => db.prepare(`${sql} LIMIT 5`).all(...a);

export function auditLinks(db) {
  const out = { orphans: {}, merged_refs: {}, merges: {}, game: {}, sites: {}, third_party: {} };
  for (const t of hubIdTables(db)) {
    if (!has(db, t)) continue;
    out.orphans[t] = n(db, `SELECT COUNT(*) AS n FROM ${tbl(db, t)} WHERE item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM items)`);
    if (has(db, "item_merges")) out.merged_refs[t] = n(db, `SELECT COUNT(*) AS n FROM ${tbl(db, t)} WHERE item_id IN (SELECT old_id FROM item_merges)`);
  }
  if (has(db, "item_merges")) {
    out.merges.total = n(db, "SELECT COUNT(*) AS n FROM item_merges");
    out.merges.old_still_an_item = n(db, "SELECT COUNT(*) AS n FROM item_merges WHERE old_id IN (SELECT id FROM items)");
    out.merges.target_missing = n(db, "SELECT COUNT(*) AS n FROM item_merges WHERE new_id NOT IN (SELECT id FROM items) AND new_id NOT IN (SELECT old_id FROM item_merges)");
    out.merges.chained = n(db, "SELECT COUNT(*) AS n FROM item_merges WHERE new_id IN (SELECT old_id FROM item_merges)");
  }
  if (has(db, "game_items")) {
    out.game.items_with_game_id = n(db, "SELECT COUNT(*) AS n FROM items WHERE game_id IS NOT NULL");
    out.game.game_id_not_in_client = n(db, "SELECT COUNT(*) AS n FROM items WHERE game_id IS NOT NULL AND game_id NOT IN (SELECT game_id FROM game_items)");
    out.game.duplicate_game_ids = n(db, "SELECT COUNT(*) AS n FROM (SELECT game_id FROM items WHERE game_id IS NOT NULL GROUP BY game_id HAVING COUNT(*) > 1)");
  }
  out.game.duplicate_meowdb_ids = n(db, "SELECT COUNT(*) AS n FROM (SELECT meowdb_id FROM items WHERE meowdb_id IS NOT NULL GROUP BY meowdb_id HAVING COUNT(*) > 1)");
  if (has(db, "item_ids")) {
    for (const s of GAME_ID_SITES) {
      // A game-id site row whose game id belongs to a different hub item than the one it points at.
      out.sites[s] = {
        rows: n(db, "SELECT COUNT(*) AS n FROM item_ids WHERE site = ?", s),
        wrong_item: n(db, `SELECT COUNT(*) AS n FROM item_ids x JOIN items g ON g.game_id = CAST(x.site_id AS INTEGER)
          WHERE x.site = ? AND x.item_id <> g.id`, s),
        sample: some(db, `SELECT x.site_id, x.item_id AS points_at, g.id AS should_be FROM item_ids x JOIN items g ON g.game_id = CAST(x.site_id AS INTEGER)
          WHERE x.site = ? AND x.item_id <> g.id`, s),
      };
    }
    out.sites["meowdb.com"] = {
      rows: n(db, "SELECT COUNT(*) AS n FROM item_ids WHERE site = 'meowdb.com'"),
      wrong_item: n(db, `SELECT COUNT(*) AS n FROM item_ids x JOIN items m ON m.meowdb_id = CAST(x.site_id AS INTEGER)
        WHERE x.site = 'meowdb.com' AND x.item_id <> m.id`),
    };
    out.sites["game_id_vs_items"] = n(db, `SELECT COUNT(*) AS n FROM item_ids x JOIN items i ON i.id = x.item_id
      WHERE x.site = 'game' AND i.game_id IS NOT NULL AND CAST(x.site_id AS INTEGER) <> i.game_id`);
  }
  if (has(db, "cards")) out.third_party.meowdb_cards_without_item = n(db, "SELECT COUNT(*) AS n FROM cards WHERE item_id NOT IN (SELECT meowdb_id FROM items WHERE meowdb_id IS NOT NULL)");
  if (has(db, "worn")) {
    out.third_party.classicrank_worn_rows = n(db, "SELECT COUNT(*) AS n FROM worn");
    out.third_party.classicrank_worn_without_item = n(db, "SELECT COUNT(*) AS n FROM worn WHERE game_id NOT IN (SELECT game_id FROM items WHERE game_id IS NOT NULL)");
  }
  if (has(db, "external_ids")) {
    for (const r of db.prepare("SELECT source, COUNT(*) AS rows FROM external_ids GROUP BY source").all()) {
      out.third_party[`external_${r.source}`] = { rows: r.rows,
        without_item: n(db, `SELECT COUNT(*) AS n FROM external_ids e WHERE e.source = ?
          AND NOT EXISTS (SELECT 1 FROM item_ids x WHERE x.site = e.source AND x.site_id = e.ext_id)
          AND NOT EXISTS (SELECT 1 FROM items i WHERE i.game_id = CAST(e.ext_id AS INTEGER))`, r.source) };
    }
  }
  if (has(db, "item_canon")) {
    // C4: the canonical layer must agree with items.game_id; ambiguous (E7d male/female twins) and unresolved are coverage, listed, never errors
    out.identity = {
      resolved: n(db, "SELECT COUNT(*) AS n FROM item_canon WHERE state = 'resolved'"),
      ambiguous: n(db, "SELECT COUNT(*) AS n FROM item_canon WHERE state = 'ambiguous'"),
      male_female_ambiguous: n(db, "SELECT COUNT(*) AS n FROM item_canon WHERE state = 'ambiguous' AND reason LIKE 'male/female%'"),
      unresolved: n(db, "SELECT COUNT(*) AS n FROM item_canon WHERE state = 'unresolved'"),
      disagrees_with_items_game_id: n(db, "SELECT COUNT(*) AS n FROM item_canon c JOIN items i ON i.id = c.item_id WHERE i.game_id IS NOT NULL AND c.canon_id IS NOT i.game_id"),
    };
  }
  out.problems = countProblems(out);
  return out;
}

/** Problems that mean a wrong link (third-party rows with no hub item yet are coverage, not errors). */
export function countProblems(a) {
  let p = 0;
  for (const v of Object.values(a.orphans)) p += v;
  for (const v of Object.values(a.merged_refs)) p += v;
  p += (a.merges.old_still_an_item || 0) + (a.merges.target_missing || 0) + (a.merges.chained || 0);
  p += (a.game.duplicate_game_ids || 0) + (a.game.duplicate_meowdb_ids || 0);
  p += a.identity?.disagrees_with_items_game_id || 0;
  for (const v of Object.values(a.sites)) p += typeof v === "number" ? v : v.wrong_item;
  return p;
}

/**
 * Safe repairs, in one transaction: rows that still name a merged id move to the item it was merged into
 * (UPDATE OR IGNORE keeps the newer row when both exist; leftovers are counted, never deleted), and
 * game-id site rows that point at the wrong item move to the item that holds that game id.
 */
export function fixLinks(db) {
  const changed = {};
  db.exec("BEGIN IMMEDIATE");
  try {
    if (has(db, "item_merges")) {
      // Flatten chains first so each old id points straight at a live item.
      for (let i = 0; i < 5; i++) db.prepare("UPDATE item_merges SET new_id = (SELECT m.new_id FROM item_merges m WHERE m.old_id = item_merges.new_id) WHERE new_id IN (SELECT old_id FROM item_merges)").run();
      for (const t of hubIdTables(db)) {
        if (!has(db, t)) continue;
        const r = db.prepare(`UPDATE OR IGNORE ${tbl(db, t)} SET item_id = (SELECT new_id FROM item_merges WHERE old_id = ${tbl(db, t)}.item_id)
          WHERE item_id IN (SELECT old_id FROM item_merges WHERE new_id IN (SELECT id FROM items))`).run();
        if (r.changes) changed[`${t}_merged`] = Number(r.changes);
      }
    }
    if (has(db, "item_ids")) {
      for (const s of GAME_ID_SITES) {
        const r = db.prepare(`UPDATE item_ids SET item_id = (SELECT g.id FROM items g WHERE g.game_id = CAST(item_ids.site_id AS INTEGER) ORDER BY g.id LIMIT 1)
          WHERE site = ? AND EXISTS (SELECT 1 FROM items g WHERE g.game_id = CAST(item_ids.site_id AS INTEGER) AND g.id <> item_ids.item_id)
          AND (SELECT COUNT(*) FROM items g WHERE g.game_id = CAST(item_ids.site_id AS INTEGER)) = 1`).run(s);
        if (r.changes) changed[`item_ids_${s}`] = Number(r.changes);
      }
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return changed;
}
