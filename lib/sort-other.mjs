// Puts items that have no category, or sit in "Other", into a real category and sub category.
// Order of trust: the item's meowdb card (MSClassic's own category), then the game id's range (the client groups ids by
// kind: 1xxxxxx equips, 2xxxxxx use, 3xxxxxx setup, 4xxxxxx etc, 5xxxxxx cash), then the name. Never overwrites a real sub.
const EQUIP = { 100: "Hat", 101: "Face Accessory", 102: "Eye Accessory", 103: "Earring", 104: "Top", 105: "Overall", 106: "Bottom", 107: "Shoes", 108: "Gloves", 109: "Shield", 110: "Cape", 111: "Ring", 112: "Pendant", 113: "Belt", 114: "Medal",
  130: "One-Handed Sword", 131: "One-Handed Axe", 132: "One-Handed Blunt Weapon", 133: "Dagger", 137: "Wand", 138: "Staff", 140: "Two-Handed Sword", 141: "Two-Handed Axe", 142: "Two-Handed Blunt Weapon", 143: "Spear", 144: "Polearm", 145: "Bow", 146: "Crossbow", 147: "Claw", 148: "Knuckle", 149: "Gun", 180: "Pet Equip" };
const USE = { 200: "Potion", 203: "Return Scroll", 204: "Scroll", 206: "Arrow", 207: "Throwing Star", 210: "Summoning Sack", 212: "Pet Food" };
const SETUP = { 301: "Chair" };
const CASH = { 500: "Pet", 503: "Store Permit", 507: "Megaphone", 513: "Safety Charm", 515: "Coupon", 516: "Emotion", 522: "Mystery Crate", 524: "Pet Food", 555: "Beauty Album", 568: "Coupon", 578: "Coloring" };
const TOP = { 1: "Equip", 2: "Use", 3: "Setup", 4: "Etc", 5: "Cash" };
/** @type {Array<[RegExp, string | null, string]>} */
const NAME = [
  [/\bcoupon\b/i, null, "Coupon"], [/chair|relaxer|\bbench\b|\bsofa\b/i, "Setup", "Chair"], [/catalyst/i, "Etc", "Crafting Material"],
  [/\bpotion\b|\belixir\b/i, "Use", "Potion"], [/mystery fashion crate|style collection/i, "Cash", "Mystery Crate"], [/megaphone/i, "Cash", "Megaphone"],
  [/\bscroll\b/i, "Use", "Scroll"], [/firework|buff\b/i, "Use", "Buff"],
];
const bad = (s) => !s || /^other$/i.test(s);

export function sortUnsorted(db) {
  // pieces meowdb calls "Cash Equip / Cash Cape" belong under Cash (sub: the part after "Cash "), whatever a market site said
  const cashMoved = db.prepare(`UPDATE items SET site_category = 'Cash', site_sub = (SELECT REPLACE(SUBSTR(s.raw, INSTR(s.raw, ' / ') + 3), 'Cash ', '') FROM item_stats s WHERE s.name_key = LOWER(items.name) AND s.stat = 'category_meowdb' AND s.raw LIKE 'Cash Equip / %' LIMIT 1)
    WHERE COALESCE(site_category, '') <> 'Cash' AND EXISTS (SELECT 1 FROM item_stats s WHERE s.name_key = LOWER(items.name) AND s.stat = 'category_meowdb' AND s.raw LIKE 'Cash Equip / %')`).run().changes;
  const rows = db.prepare("SELECT id, name, game_id, site_category c, site_sub s FROM items WHERE COALESCE(site_sub,'') IN ('','Other') OR COALESCE(site_category,'') IN ('','Other')").all();
  const card = db.prepare("SELECT raw FROM item_stats WHERE name_key = LOWER(?) AND stat = 'category_meowdb' AND raw IS NOT NULL LIMIT 1");
  const upd = db.prepare("UPDATE items SET site_category = ?, site_sub = ? WHERE id = ?");
  let n = 0; const why = {};
  for (const r of rows) {
    let c = bad(r.c) ? null : r.c, s = bad(r.s) ? null : r.s, from = "";
    const raw = card.get(r.name)?.raw; if (raw && raw.includes(" / ")) { const [a, b] = raw.split(" / "); if (!c) c = a; if (!s && !bad(b) && a === c) { s = b; from = "card"; } }
    const g = Number(r.game_id), p3 = Number.isFinite(g) && g >= 1e6 ? Math.floor(g / 1e4) : null, top = p3 ? TOP[Math.floor(p3 / 100)] : null;
    if (!c && top) c = top;
    if (!s && p3 && c === top) { const t = { Equip: EQUIP, Use: USE, Setup: SETUP, Cash: CASH }[c]; if (t?.[p3]) { s = t[p3]; from = "id"; } }
    if (!s) for (const [re, cat, sub] of NAME) if (re.test(r.name) && (!cat || !c || c === cat)) { c = c || cat; s = sub; from = "name"; break; }
    if (!c || (c === r.c && (s || r.s) === r.s)) continue;
    if (c === r.c && !s) continue;
    upd.run(c, s || r.s || "Other", r.id); n++; why[from || "category"] = (why[from || "category"] || 0) + 1;
  }
  return { changed: n, cashMoved, by: why, left: db.prepare("SELECT COUNT(*) n FROM items WHERE COALESCE(site_sub,'') IN ('','Other') OR COALESCE(site_category,'') IN ('','Other')").get().n };
}
