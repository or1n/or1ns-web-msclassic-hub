// The market per item type (equips, use, scrolls, stars, cash, etc): how many items, how many listings and sales cozy.markets has seen
// in total, and the mesos that changed hands (sold x usual price), from the newest cozy.markets list read of each item.
const EQUIP = new Set(["Bottom", "Bow", "Cape", "Claw", "Crossbow", "Dagger", "Earring", "Equip", "Gloves", "Hat", "Overall", "Polearm", "Shield", "Shoes", "Spear", "Staff", "Top", "Wand"]);
export const typeOf = (cat) => (EQUIP.has(cat) ? "Equips" : { Use: "Use", Scrolls: "Scrolls", Stars: "Stars", Cash: "Cash", Etc: "Etc" }[cat] || "Other");

export function marketByType(db) {
  const rows = db.prepare(`SELECT i.id, i.category, i.usual,
      (SELECT listed FROM price_points p WHERE p.item_id = i.id AND p.source = 'cozy.markets' AND p.listed IS NOT NULL ORDER BY captured_at DESC LIMIT 1) AS listed,
      (SELECT sold FROM price_points p WHERE p.item_id = i.id AND p.source = 'cozy.markets' AND p.sold IS NOT NULL ORDER BY captured_at DESC LIMIT 1) AS sold
    FROM items i`).all();
  const out = new Map();
  for (const r of rows) {
    const t = typeOf(r.category), o = out.get(t) || { type: t, items: 0, priced: 0, listed: 0, sold: 0, volume: 0 };
    o.items++; if (r.usual) o.priced++; o.listed += r.listed || 0; o.sold += r.sold || 0; o.volume += (r.sold || 0) * (r.usual || 0);
    out.set(t, o);
  }
  const all = [...out.values()], total = all.reduce((a, b) => a + b.volume, 0) || 1;
  for (const o of all) { o.volume_share = Math.round(o.volume / total * 1000) / 10; o.sell_through = o.listed ? Math.round(o.sold / o.listed * 1000) / 10 : null; }
  return all.sort((a, b) => b.volume - a.volume);
}
