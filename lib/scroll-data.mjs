// Reads for the Scroll Lab routes: one item's listings (flagged ones left out, as /api/listings does), its base stats, the sold-against-asked factor,
// and the sets Hot searches. Only reads; the maths is in scroll-calc.mjs.
import { itemStatsFor } from "./db.mjs";

export const SLOT_OF = { Dagger: "dagger", Bow: "bow", Crossbow: "crossbow", Spear: "spear", Polearm: "polearm", "One-Handed Sword": "ohsword", "One-Handed Axe": "ohaxe", "One-Handed Blunt Weapon": "ohblunt", "Two-Handed Sword": "thsword", "Two-Handed Axe": "thaxe", "Two-Handed Blunt Weapon": "thblunt", Wand: "wand", Staff: "staff", Shield: "shield", Claw: "claw", Gloves: "gloves", Earring: "earring", Cape: "cape", Hat: "hat", Top: "top", Bottom: "bottom", Overall: "overall", Shoes: "shoes" };

/** @returns {{ item: any, listings: any[], removed: number }} */
export function loadListings(db, id) {
  const item = db.prepare("SELECT id, name, level, job, usual, icon_url, site_sub, game_id, site_category FROM items WHERE id = ?").get(id) ?? null;
  const scan = db.prepare("SELECT id FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id);
  if (!item || !scan) return { item, listings: [], removed: 0 };
  const rows = db.prepare("SELECT price, slots, stats_json, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was FROM listings WHERE scan_id = ? AND price > 0 ORDER BY price LIMIT 6000").all(scan.id)
    .map((l) => ({ price: l.price, slots: l.slots, stock: l.stock, listed_at: l.listed_at, vs_fm: l.vs_fm, channel: l.channel, room: l.room, shop: l.shop, shop_title: l.shop_title, map_name: l.map_name, was: l.was, stats: l.stats_json ? JSON.parse(l.stats_json) : {} }));
  const sigOf = (l) => `${l.price}|${l.listed_at}|${l.channel}|${l.room}`;
  const flagged = new Set(db.prepare("SELECT sig FROM listing_flags WHERE item_id = ?").all(id).map((f) => f.sig));
  const listings = [];
  for (const l of rows) { const sig = sigOf(l); if (!flagged.has(sig)) listings.push({ ...l, sig }); }
  return { item, listings, removed: rows.length - listings.length };
}

/** The item's own stats as { stat: value } (slots, base W.ATK, npc_price ...). */
export function baseStats(db, name) {
  const st = itemStatsFor(db, [name]);
  const o = Object.values(st)[0] || {};
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, /** @type {any} */ (x)?.value]));
}

/** What a sale pays as a share of the asked price: the item's own, else its category's, else the market's; 1 when valued at asks. */
export function sellFactorFor(cal, id, cat, basis) {
  if (basis === "asks" || !cal) return 1;
  return cal.items?.[id]?.factor ?? cal.priors?.[cat] ?? cal.priors?._all ?? 1;
}

/** Items that have a scan with listings and a slot we can scroll (the page used /api/scanned-items for this). */
export function scannedEquips(db, limit = 400) {
  return db.prepare(`SELECT i.id, i.name, i.level, i.job, i.site_sub, i.icon_url, i.game_id FROM items i JOIN scans s ON s.id = (SELECT id FROM scans WHERE item_id = i.id ORDER BY captured_at DESC, id DESC LIMIT 1)
    WHERE (i.site_category = 'Equip' OR i.site_sub IS NOT NULL) AND s.listing_count > 0 ORDER BY i.name, i.id LIMIT ?`).all(limit).filter((i) => SLOT_OF[i.site_sub]);
}
