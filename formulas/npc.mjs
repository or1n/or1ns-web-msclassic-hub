// What a player can buy from NPC shops: shop items can need a citizenship grade ("Town Resident+") and are only sold in the player's own citizenship town.
// Items above the player's grade are not counted: the market price is used for them until the grade is raised.
export const GRADE_NAMES = ["Traveler", "Visitor", "Helpful Stranger", "Recognized Guest", "Town Resident", "Trusted Neighbor", "Distinguished Citizen", "Town Patron", "Guardian of the Village", "Citizen of Honor"];   // grade 1..10
export const gradeOf = (rank) => (rank ? GRADE_NAMES.indexOf(rank) + 1 : 0);
export const shopDiscountPct = (grade) => (grade <= 0 ? 0 : grade >= 10 ? 25 : 2 * grade + 3);
export const TOWNS = ["Henesys", "Kerning City"];
/** shops: the hub's /api/npc-shops list. player: { town, grade, discountPct? } (discountPct overrides the grade's own discount).
 *  -> { "<lower case item name>": { price, name, shop, town, rank } } the cheapest price the player can really pay. */
export function npcPricesFor(shops, player = {}) {
  const grade = Number(player.grade) || 0, town = player.town || null;
  const disc = player.discountPct != null && player.discountPct !== "" ? Number(player.discountPct) : shopDiscountPct(grade);
  const out = {};
  for (const s of shops || []) {
    if (!s.active) continue;
    for (const it of s.items) {
      const need = gradeOf(it.rank);
      if (need) { if (!town || s.town !== town || grade < need) continue; }          // rank items: only in your own town and only with the grade
      const price = need ? Math.round((it.price * (100 - disc)) / 100) : it.price;
      const k = it.name.toLowerCase();
      if (!out[k] || price < out[k].price) out[k] = { price, name: it.name, shop: s.title, town: s.town, rank: it.rank };
    }
  }
  return out;
}

// ---- the player's citizenship and crafting levels, shared by every app (same browser storage) ----
const KEY = "msc.citizen.v1";
export const CRAFTS = [["smithing", "Smithing"], ["weaponcrafting", "Weaponcrafting"], ["tailoring", "Tailoring"], ["woodcrafting", "Woodcrafting"], ["leatherworking", "Leatherworking"], ["arcforge", "Arcforge"]];
export const DEFAULT_CITIZEN = { town: "Kerning City", grade: 4, discountPct: null, craft: {} };   // Recognized Guest in Kerning City
export function getCitizen() { try { return { ...DEFAULT_CITIZEN, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { ...DEFAULT_CITIZEN }; } }
export function setCitizen(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage blocked */ } }
// The box itself is drawn by shared/js/citizen-box.mjs (citizenBoxView); bindCitizenBox(host, onChange) wires it.
export function bindCitizenBox(host, onChange) {
  host.addEventListener("change", (e) => {
    const t = e.target, c = getCitizen();
    if (t.dataset.cz) c[t.dataset.cz] = t.dataset.cz === "town" ? t.value : t.value === "" ? null : Number(t.value);
    else if (t.dataset.craft) c.craft = { ...(c.craft || {}), [t.dataset.craft]: Number(t.value) || 0 };
    else return;
    setCitizen(c); onChange?.(c);
  });
}
