// One item, many spellings: every source writes names a little differently ("White Bandage" and "White Bandage (Alt)", curly and straight quotes,
// "- MapleStory Classic" page titles, "Two-handed" and "Two-Handed"). The hub keeps ONE item per real item and remembers every other spelling as an
// alias, so a capture from any site lands on the same item and nothing is stored twice.

/** A name reduced to what identifies it: lower case, no accents, no quotes or punctuation, no site suffixes, "(Alt)" and similar tags dropped. */
export function aliasKey(name) {
  return String(name ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/\s*[-|–]\s*(maplestory classic|niameowdb|cozy market|meso watch).*$/i, "")
    .replace(/\((alt|alternate|old|new|event|cash)\)/g, "")
    .replace(/[‘’“”'"`.,:;!?]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

export function ensureAliases(db) {
  db.exec("CREATE TABLE IF NOT EXISTS item_aliases (item_id INTEGER NOT NULL, alias TEXT NOT NULL, alias_key TEXT NOT NULL, source TEXT, PRIMARY KEY (alias_key, item_id))");
  db.exec("CREATE INDEX IF NOT EXISTS item_aliases_key ON item_aliases (alias_key)");
}

/** Remember a spelling for an item (does nothing for the item's own name or an empty one). */
export function addAlias(db, itemId, alias, source = null) {
  const k = aliasKey(alias); if (!itemId || !k) return false;
  const own = db.prepare("SELECT name FROM items WHERE id = ?").get(itemId);
  if (!own) return false;   // unknown item: nothing to file the spelling under
  if (own && aliasKey(own.name) === k && own.name === alias) return false;
  db.prepare("INSERT OR IGNORE INTO item_aliases (item_id, alias, alias_key, source) VALUES (?, ?, ?, ?)").run(itemId, String(alias).slice(0, 200), k, source);
  return true;
}

/** The item a name belongs to: exact name, then its alias key against item names and every known alias. Returns { id, how } or null. */
export function findItem(db, name) {
  if (!name) return null;
  let r = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) LIMIT 1").get(name); if (r) return { id: r.id, how: "name" };
  const k = aliasKey(name); if (!k) return null;
  r = db.prepare("SELECT item_id AS id FROM item_aliases WHERE alias_key = ? LIMIT 1").get(k); if (r) return { id: r.id, how: "alias" };
  // an item whose own name normalises to the same key
  const same = db.prepare("SELECT id, name FROM items").all().filter((i) => aliasKey(i.name) === k);
  if (same.length === 1) { addAlias(db, same[0].id, name, "normalised"); return { id: same[0].id, how: "normalised" }; }
  return null;
}

/** Fill the alias table from what the hub already knows: other sites' names for the same game id, card names, and spellings that normalise alike. */
export function rebuildAliases(db) {
  ensureAliases(db); let added = 0;
  const items = db.prepare("SELECT id, name, game_id, meowdb_id FROM items").all(), byKey = new Map();
  for (const i of items) { const k = aliasKey(i.name); (byKey.get(k) || byKey.set(k, []).get(k)).push(i); }
  // two items that normalise to the same key are spellings of one item: the one with more data keeps the name, the other becomes an alias (kept as its own row; merging rows is a manual step)
  for (const [, list] of byKey) if (list.length > 1) for (const i of list.slice(1)) if (addAlias(db, list[0].id, i.name, "same-spelling")) added++;
  for (const r of db.prepare("SELECT c.name AS n, i.id AS id FROM cards c JOIN items i ON i.meowdb_id = c.item_id WHERE c.name <> i.name").all()) if (addAlias(db, r.id, r.n, "meowdb card")) added++;
  for (const r of db.prepare("SELECT e.name AS n, e.source AS s, i.id AS id FROM external_ids e JOIN items i ON CAST(i.game_id AS TEXT) = e.ext_id WHERE e.name <> i.name").all()) if (addAlias(db, r.id, r.n, r.s)) added++;
  return { added, aliases: db.prepare("SELECT COUNT(*) AS n FROM item_aliases").get().n };
}
