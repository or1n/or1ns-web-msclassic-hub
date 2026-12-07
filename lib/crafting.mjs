// Reads the captured meowdb crafting page (every discipline expanded) into recipes:
// { discipline, kind, level, name, exp, ingredients: [{ name, qty }], cost, available } (level 10 is not open yet).
const DISCIPLINES = ["Smithing", "Weaponcrafting", "Tailoring", "Woodcrafting", "Leatherworking", "Arcforge"];
const KINDS = new Set(["Materials", "Equipment", "Consumables", "Other"]);
export function parseCrafting(text) {
  const lines = String(text).split("\n").map((l) => l.trim());
  const out = []; let disc = null, kind = null, level = null, cur = null, open = false;
  const push = () => { if (cur && cur.name && cur.cost != null) out.push(cur); cur = null; };   // a recipe is complete when its cost line was read
  for (const raw of lines) {
    const dm = raw.match(/^## (Smithing|Weaponcrafting|Tailoring|Woodcrafting|Leatherworking|Arcforge)$/);
    if (dm) { push(); disc = dm[1]; kind = null; level = null; open = true; continue; }
    if (!open || !disc) continue;
    if (/^(or browse all|Bag Import|Crafting EXP|Efficiency Guide)/.test(raw) && out.length) { /* keep reading: next discipline header may follow */ }
    if (KINDS.has(raw)) { push(); kind = raw; continue; }
    if (/^[^\w]+$/.test(raw) || /^(Getting started|Cost to reach|Discipline)/.test(raw)) { push(); kind = null; level = null; continue; }
    let line = raw;
    const lv = line.match(/^Level (\d+)\((\d+) recipes?\)(.*)$/);
    if (lv) { push(); level = Number(lv[1]); line = lv[3].replace(/^Not available yet|Not available yet$/g, "").trim(); if (!line) continue; }
    if (level == null || !kind) continue;
    const exp = line.match(/^\+(\d+) EXP$/);
    if (exp && cur) { cur.exp = Number(exp[1]); continue; }
    const ing = line.match(/^-(.+?)x(\d+)$/);
    if (ing && cur) { cur.ingredients.push({ name: ing[1].trim(), qty: Number(ing[2]) }); continue; }
    const cost = line.match(/^Cost([\d,]+) meso$/);
    if (cost && cur) { cur.cost = Number(cost[1].replace(/,/g, "")); push(); continue; }
    if (/^(Expand all|Collapse all)/.test(line) || /recipes$/.test(line) && !cur) continue;
    // a new recipe name
    if (!cur || cur.cost != null) { push(); cur = { discipline: disc, kind, level, name: line, exp: null, ingredients: [], cost: null, available: level <= 9 }; }
  }
  push();
  return out.map(cleanRecipe);
}

/** Splits "Screwx10" into name "Screw" and makes 10, and drops a stuck "Not available yet" label. Safe to run twice. */
export function cleanRecipe(r) {
  let name = String(r.name).replace(/^Not available yet/i, "").trim();
  let makes = r.makes ?? 1;
  const m = name.match(/^(.+?)x(\d+)$/);
  if (m) { name = m[1].trim(); makes = Number(m[2]); }
  return { ...r, name, makes };
}
