// Turns the captured meowdb NPC shop page (data/reference/meowdb.com/pages/npc-shops.json) into rows: which NPC sells what, where, for how much,
// and which citizenship rank unlocks it. Towns not open in this release (Orbis, El Nath, ...) are kept and marked inactive.
const RANKS = ["Traveler", "Visitor", "Helpful Stranger", "Recognized Guest", "Town Resident", "Trusted Neighbor", "Distinguished Citizen", "Town Patron", "Guardian of the Village", "Citizen of Honor"];
const INACTIVE_TOWN = /orbis|el nath|ludibrium|aquarium|leafre|mu lung|nihal|ariant|magatia|omega|korean folk|temple of time/i;
export function parseNpcShops(text) {
  const lines = String(text).split("\n").map((l) => l.trim());
  let town = null; const shops = []; let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith("## ")) { town = l.slice(3).trim(); cur = null; continue; }
    if (!town || /^Browse all|^Close/.test(l)) continue;
    if (lines[i + 1] && /^(Launch|Current|.*prices)$/i.test(lines[i + 1]) && lines[i + 2]?.startsWith("Map:")) {
      cur = { town, title: l, price_set: lines[i + 1], map: lines[i + 2].slice(4).trim(), items: [], active: !INACTIVE_TOWN.test(town) };
      shops.push(cur); i += 2; continue;
    }
    if (cur && l.startsWith("|")) {
      const cells = l.split("|").map((c) => c.trim()).filter(Boolean);
      const m = (cells[1] || "").match(/^([\d,]+)\s*mesos?$/i); if (!m || !cells[0]) continue;
      let name = cells[0], rank = null;
      for (const r of RANKS) if (name.endsWith(r + "+")) { rank = r; name = name.slice(0, -(r.length + 1)); break; }
      let gender = null; const g = name.match(/\s\((M|F)\)$/); if (g) { gender = g[1] === "M" ? "male" : "female"; name = name.slice(0, -g[0].length); }
      cur.items.push({ name, price: Number(m[1].replace(/,/g, "")), rank, gender });
    }
  }
  return shops;
}
/** Cheapest NPC price of each item name across active shops: { "Gloves Attack Scroll: Lesser": { price, npc, map, rank } } */
export function npcPrices(shops) {
  const out = {};
  for (const s of shops) if (s.active) for (const it of s.items) { const k = it.name.toLowerCase(); if (!out[k] || it.price < out[k].price) out[k] = { name: it.name, price: it.price, shop: s.title, town: s.town, map: s.map, rank: it.rank }; }
  return out;
}
