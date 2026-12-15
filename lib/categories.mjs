// One category scheme for the whole project. The site's own categories (Equip, Use, Setup, Etc, Cash) plus its
// sub-categories (Earring, Hat, ...) are kept as they are; `category` is the planner's scheme: an equipment slot
// for equips, otherwise the site category. Names are only used as a guess when the site did not say.
export const SLOT_CATEGORIES = ["Claw", "Gloves", "Cape", "Earring", "Hat", "Overall", "Top", "Bottom", "Shoes", "Stars", "Pet", "Weapon", "Accessory"];
export const SITE_CATEGORIES = ["Equip", "Use", "Setup", "Etc", "Cash"];

const SUB_TO_SLOT = {
  earring: "Earring", "ear accessory": "Earring", hat: "Hat", cap: "Hat", top: "Top", bottom: "Bottom", overall: "Overall",
  gloves: "Gloves", glove: "Gloves", shoes: "Shoes", shoe: "Shoes", cape: "Cape", claw: "Claw", "throwing star": "Stars", stars: "Stars",
  pet: "Pet", "pet equip": "Pet",
};

export function guessSlot(name) {
  const n = String(name || "").toLowerCase();
  if (/\b(wolbi|icicle|kumbi|mokbi|tobi|steely|subi|throwing star)\b/.test(n)) return "Stars";
  if (/scroll/.test(n)) return "Scrolls";
  if (/glove|cleave/.test(n)) return "Gloves";
  if (/claw|slain|avarice/.test(n)) return "Claw";
  if (/glove/.test(n)) return "Gloves";
  if (/cape|napoleon/.test(n)) return "Cape";
  if (/earring|pansy|emerald|maple leaf|skull|red-hearted/.test(n)) return "Earring";
  if (/\bhat\b|sonata/.test(n)) return "Hat";
  if (/overall|robe/.test(n)) return "Overall";
  if (/pants|bottom/.test(n)) return "Bottom";
  if (/\btop\b|china|pullover|blouse|shirt/.test(n)) return "Top";
  if (/shoe|goni|boots/.test(n)) return "Shoes";
  return null;
}

/** Planner category for an item: site sub-category first, then the site category, then the name. */
/** @param {{ siteCategory?: any, siteSub?: any, name?: any, current?: any }} item */
export function categoryFor({ siteCategory, siteSub, name, current }) {
  // an item page says e.g. "Gloves · Lv 40 · Thief": the part before the first dot is the sub-category
  const subFromCat = String(siteCategory || "").includes(" · ") ? String(siteCategory).split(" · ")[0] : "";
  const sub = String(siteSub || subFromCat || "").toLowerCase();
  if (SUB_TO_SLOT[sub]) return SUB_TO_SLOT[sub];
  const cat = SITE_CATEGORIES.find((c) => c.toLowerCase() === String(siteCategory || "").toLowerCase());
  if (cat && cat !== "Equip") return cat === "Use" && /scroll/i.test(name || "") ? "Scrolls" : cat;
  const slot = guessSlot(name);
  if (slot) return slot;
  return current && current !== "Other" ? current : cat || "Other";
}
