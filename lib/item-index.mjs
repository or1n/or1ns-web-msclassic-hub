import { safeIdent, tableNames, txBegin, txCommit, txRollback } from "./sql.mjs";
import { ident, tableInfo, oneOf } from "./sql-ident.mjs";
import { statKey } from "./db.mjs";
// The meowdb "All Items A-Z" page lists every item of the Classic World under its category: EQUIP > Bottom (175) > names with "(Lv 10)".
// parseItemIndex turns its visible text into rows { top, sub, name, level }; applyItemIndex files them into the hub's items by name.
const TOPS = new Map([["EQUIP", "Equip"], ["USE", "Use"], ["SETUP", "Setup"], ["ETC", "Etc"], ["CASH", "Cash"], ["CASH EQUIP", "Cash Equip"]]);
export function parseItemIndex(text) {
  const rows = []; let top = null, sub = null;
  for (const raw of String(text).split("\n")) {
    const l = raw.trim(); if (!l) continue;
    if (TOPS.has(l)) { top = TOPS.get(l); sub = null; continue; }
    const h = l.match(/^(.+?) \(([\d,]+)\)$/);
    if (top && h && !/^Lv/.test(h[2])) { sub = h[1]; continue; }
    if (!top || !sub) continue;
    const m = l.match(/^(.*?)(?: \(Lv (\d+)\))?$/); if (!m[1] || /^(Browse all|Back to|Show |Alphabetical|All Items)/.test(l)) continue;
    rows.push({ top, sub, name: m[1].trim(), level: m[2] ? Number(m[2]) : null });
  }
  return rows;
}
/** File the rows into items.site_category / site_sub / level by name (only where those are still empty, so cozy.markets' own places win). */
export function applyItemIndex(db, rows) {
  // meowdb's own list is the authority on what an item is (Reef Claw is a Dagger, not a Claw): it overrides the category, sub category and level
  const upd0 = db.prepare("UPDATE items SET site_category = ?, site_sub = ?, level = COALESCE(?, level), category = CASE WHEN ? = 'Equip' AND ? IN ('Claw','Gloves','Cape','Earring','Hat','Top','Bottom','Overall','Shoes','Shield','Dagger','Bow','Crossbow','Wand','Staff','Spear','Polearm') THEN ? ELSE category END WHERE LOWER(name) = LOWER(?)");
  const upd = { run: (top, sub, level, name) => upd0.run(top, sub, level, top, sub, sub, name) };
  // names the market has never listed are added too (the Wiki holds every item of the game), without prices
  const ins = db.prepare("INSERT INTO items (name, category, source, site_category, site_sub, level, updated_at) VALUES (?, 'Other', 'meowdb.com', ?, ?, ?, ?)");
  let n = 0, added = 0; const now = new Date().toISOString(); txBegin(db);
  try {
    for (const r of rows) {
      const c = Number(upd.run(r.top, r.sub, r.level, r.name).changes); n += c;
      if (!c) added += Number(ins.run(r.name, r.top, r.sub, r.level, now).changes);
    }
    txCommit(db);
  } catch { txRollback(db); }
  return n + added;
}

/** The all-items page links every item to its own page: /msclassic/item-db/<id>. Returns [{ id, name }]. */
export function parseItemLinks(html) {
  const out = [];
  for (const m of String(html).matchAll(/href="\/msclassic\/item-db\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const name = m[2].replace(/<[^>]+>/g, " ").replace(/\s*\(Lv \d+\)\s*$/, "").replace(/\s+/g, " ").trim();
    if (name) out.push({ id: Number(m[1]), name });
  }
  return out;
}
/** Sets items.meowdb_id from those links (by name; the first id of a name wins). */
export function applyItemLinks(db, links) {
  const upd = db.prepare("UPDATE items SET meowdb_id = ? WHERE LOWER(name) = LOWER(?) AND meowdb_id IS NULL");
  let n = 0; txBegin(db);
  try { for (const l of links) n += Number(upd.run(l.id, l.name).changes); txCommit(db); } catch { txRollback(db); }
  return n;
}

/** Stats of an item whose name others share are keyed "name#id": the rows follow the item to its new id. */
function moveStatKeys(db, from, to) {
  if (!tableNames(db).has("item_stats")) return;
  const name = db.prepare("SELECT name FROM items WHERE id = ?").get(to)?.name;
  if (name == null) return;
  db.prepare("UPDATE OR IGNORE item_stats SET name_key = ? WHERE name_key LIKE ?").run(statKey(db, name, to), "%#" + from);
}

/** Moves item `from` to id `to` (its cozy.markets id): every row about it follows. If an item already has id `to`, the two are
 *  merged (its empty fields filled from `from`, which then goes). Returns "moved", "merged" or null (nothing to do). */
export function relinkItem(db, from, to, inTx = false) {
  from = Number(from); to = Number(to);
  if (!(from > 0 && to > 0) || from === to || !db.prepare("SELECT 1 FROM items WHERE id = ?").get(from)) return null;
  const tables = tableNames(db);
  const kids = [...tables].filter((t) => t !== "items" && tableInfo(db, t).some((c) => c.name === "item_id"));
  const names = tableInfo(db, "items").map((c) => c.name);
  const cols = names.filter((c) => c !== "id").map((c) => safeIdent(c, names));
  const setList = cols.map((c) => c + " = COALESCE(" + c + ", (SELECT " + c + " FROM items WHERE id = :old))").join(", ");
  const run = () => {
    try { db.prepare("INSERT OR REPLACE INTO item_merges (old_id, new_id, merged_at) VALUES (?, ?, ?)").run(from, to, new Date().toISOString()); } catch { /* no merges table (old database) */ }
    // no item at `to` yet: rename the item first, so every moved row points at an item that exists (the item-reference triggers check it)
    if (!db.prepare("SELECT 1 FROM items WHERE id = ?").get(to)) {
      db.prepare("UPDATE items SET id = ? WHERE id = ?").run(to, from);
      for (const t of kids) db.prepare(`UPDATE OR IGNORE ${ident(t, tables)} SET item_id = ? WHERE item_id = ?`).run(to, from);
      return "moved";
    }
    for (const t of kids) { db.prepare(`UPDATE OR IGNORE ${ident(t, tables)} SET item_id = ? WHERE item_id = ?`).run(to, from); db.prepare(`DELETE FROM ${ident(t, tables)} WHERE item_id = ?`).run(from); }
    if (db.prepare("SELECT 1 FROM items WHERE id = ?").get(to)) {
      db.prepare(`UPDATE items SET ${oneOf(setList, [setList])} WHERE id = :new`).run({ old: from, new: to });
      db.prepare("DELETE FROM items WHERE id = ?").run(from); return "merged";
    }
    db.prepare("UPDATE items SET id = ? WHERE id = ?").run(to, from); return "moved";
  };
  const relink = () => { const r = run(); moveStatKeys(db, from, to); return r; };
  if (inTx) return relink();
  db.exec("PRAGMA foreign_keys = OFF"); txBegin(db);
  try { const r = relink(); txCommit(db); return r; } catch (e) { txRollback(db); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
}

/** cozy.markets numbers its items like meowdb does (Coconut Knife is /items/564 on both), so every item the hub numbered itself
 *  (5,000,000 and up) moves to its meowdb id. Returns { moved, merged }. */
export function relinkToCozyIds(db) {
  // an item at that id with another name is a different item (a cash box renamed on one site): left alone
  const todo = db.prepare("SELECT b.id, b.meowdb_id FROM items b LEFT JOIN items a ON a.id = b.meowdb_id WHERE b.id >= 5000000 AND b.meowdb_id > 0 AND b.meowdb_id < 5000000 AND (a.id IS NULL OR LOWER(a.name) = LOWER(b.name))").all();
  const out = { moved: 0, merged: 0 };
  if (!todo.length) return out;
  db.exec("PRAGMA foreign_keys = OFF"); txBegin(db);
  try { for (const t of todo) { const r = relinkItem(db, t.id, t.meowdb_id, true); if (r) out[r]++; } txCommit(db); }
  catch (e) { txRollback(db); throw e; } finally { db.exec("PRAGMA foreign_keys = ON"); }
  return out;
}
