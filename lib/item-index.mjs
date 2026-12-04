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
  const SLOTS = new Set(["Claw", "Gloves", "Cape", "Earring", "Hat", "Top", "Bottom", "Overall", "Shoes", "Shield", "Dagger", "Bow", "Crossbow", "Wand", "Staff", "Spear", "Polearm"]);
  const upd0 = db.prepare("UPDATE items SET site_category = ?, site_sub = ?, level = COALESCE(?, level), category = CASE WHEN ? = 'Equip' AND ? IN ('Claw','Gloves','Cape','Earring','Hat','Top','Bottom','Overall','Shoes','Shield','Dagger','Bow','Crossbow','Wand','Staff','Spear','Polearm') THEN ? ELSE category END WHERE LOWER(name) = LOWER(?)");
  const upd = { run: (top, sub, level, name) => upd0.run(top, sub, level, top, sub, sub, name) };
  // names the market has never listed are added too (the Wiki holds every item of the game), without prices
  const ins = db.prepare("INSERT INTO items (name, category, source, site_category, site_sub, level, updated_at) VALUES (?, 'Other', 'meowdb.com', ?, ?, ?, ?)");
  let n = 0, added = 0; const now = new Date().toISOString(); db.exec("BEGIN");
  try {
    for (const r of rows) {
      const c = Number(upd.run(r.top, r.sub, r.level, r.name).changes); n += c;
      if (!c) added += Number(ins.run(r.name, r.top, r.sub, r.level, now).changes);
    }
    db.exec("COMMIT");
  } catch { db.exec("ROLLBACK"); }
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
  let n = 0; db.exec("BEGIN");
  try { for (const l of links) n += Number(upd.run(l.id, l.name).changes); db.exec("COMMIT"); } catch { db.exec("ROLLBACK"); }
  return n;
}
