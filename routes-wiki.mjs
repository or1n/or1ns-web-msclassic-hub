// D6: the wiki back-end pages as data: /api/wiki/<page> (formulas, classes, skills, shops, crafting) and /api/wiki/item-crafting.
// Declared fields only, paged (?limit up to 200, ?offset), server-side search (?q) and sort (?sort, ?dir). Read only.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { releasedSkills } from "./lib/released.mjs";
import { CLASS_SPEC, FORMULA_SPEC, RECIPE_SPEC, SHOP_SPEC, SKILL_SPEC, classRows, craftingFor, formulaRows, loadRecipes, shopRows, skillRows, wikiPage } from "./lib/wiki-data.mjs";

const query = (c) => Object.fromEntries(c.url.searchParams);
const catalog = async (DATA) => { let j = { skills: [] }; try { j = JSON.parse(readFileSync(join(DATA, "reference", "skills-catalog.json"), "utf8")); } catch { /* none yet */ } return releasedSkills(DATA, j.skills || []); };
const SUM = (what) => `D6: ${what}, declared fields only, paged ({ total, sort, dir, rows }; ?q search, ?sort, ?dir, ?limit up to 200, ?offset).`;

export const wikiRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/wiki/formulas", summary: SUM("the documented game formulas with a sample result the hub computes"), handler: (req, res, c) => c.send(req, res, 200, wikiPage(formulaRows(), query(c), FORMULA_SPEC)) })
  .add({ method: "GET", path: "/api/wiki/classes", summary: SUM("jobs with their line, advancement level and skill count; parked 3rd/4th job hidden"), handler: async (req, res, c) => c.send(req, res, 200, wikiPage(classRows(await catalog(c.DATA)), query(c), CLASS_SPEC)) })
  .add({ method: "GET", path: "/api/wiki/skills", summary: SUM("skills (?job= narrows to one job); parked 3rd/4th job hidden"), handler: async (req, res, c) => { const q = query(c), rows = skillRows(await catalog(c.DATA)).filter((s) => !q.job || s.job === q.job); return c.send(req, res, 200, wikiPage(rows, q, SKILL_SPEC)); } })
  .add({ method: "GET", path: "/api/wiki/shops", summary: SUM("NPC shop rows: which shop sells which item, where, for how much (?item= is an exact item name: where is it sold)"), handler: (req, res, c) => { const q = query(c), rows = shopRows(c.DATA).filter((r) => !q.item || String(r.item).toLowerCase() === q.item.toLowerCase()); return c.send(req, res, 200, wikiPage(rows, q, SHOP_SPEC)); } })
  .add({ method: "GET", path: "/api/wiki/crafting", summary: SUM("crafting recipes (?discipline= narrows to one)"), handler: (req, res, c) => { const q = query(c), rows = loadRecipes(c.DATA).filter((r) => !q.discipline || r.discipline === q.discipline); return c.send(req, res, 200, wikiPage(rows, q, RECIPE_SPEC)); } })
  .add({ method: "GET", path: "/api/wiki/item-crafting", summary: "D6: for one item (?id= hub id or ?name=): the recipes that make it and the recipes that use it, plus the NPC shops that sell it: { name, makes, uses, sold }.", handler: (req, res, c) => {
    const q = query(c); let name = String(q.name || "").slice(0, 120);
    if (!name && Number(q.id) > 0) name = c.db.prepare("SELECT name FROM items WHERE id = ?").get(Number(q.id))?.name || "";
    if (!name) return c.send(req, res, 404, { error: "no such item" });
    const sold = shopRows(c.DATA).filter((r) => String(r.item).toLowerCase() === name.toLowerCase()).slice(0, 50).map((r) => Object.fromEntries(SHOP_SPEC.fields.map((f) => [f, r[f]])));
    // icons by name from the items table (declared field icon_url only)
    const memo = new Map(), icon = (n) => { const k = String(n).toLowerCase(); if (!memo.has(k)) { let u = null; try { u = c.db.prepare("SELECT icon_url FROM items WHERE name = ? COLLATE NOCASE AND icon_url IS NOT NULL ORDER BY (game_id IS NULL), id LIMIT 1").get(n)?.icon_url ?? null; } catch { /* no icon */ } memo.set(k, u); } return memo.get(k); };
    const dress = (r) => ({ ...r, icon_url: icon(r.name), ingredients: (r.ingredients || []).map((i) => ({ ...i, icon_url: icon(i.name) })) });
    const cr = craftingFor(loadRecipes(c.DATA), name);
    return c.send(req, res, 200, { name, makes: cr.makes.map(dress), uses: cr.uses.map(dress), sold });
  } });
