// D6: the wiki back-end pages as data: /api/wiki/<page> (formulas, classes, skills, shops, crafting) and /api/wiki/item-crafting.
// Declared fields only, paged (?limit up to 200, ?offset), server-side search (?q) and sort (?sort, ?dir). Read only.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { join } from "node:path";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { releasedSkills } from "./lib/released.mjs";
import { itemPicture, shopKeeper } from "./lib/game-pictures.mjs";
import { questRewardRows, QUEST_REWARD_SPEC } from "./lib/quest-rewards.mjs";
import { calcFormula, osmsPage } from "./lib/osms-page.mjs";
import { API_SPEC, CITIZEN_SPEC, apiRows, citizenshipRows, CLASS_SPEC, FORMULA_SPEC, RECIPE_SPEC, SHOP_SPEC, SKILL_SPEC, classRows, craftingFor, formulaRows, loadRecipes, shopRows, skillRows, wikiPage } from "./lib/wiki-data.mjs";

const API_FILE = fileURLToPath(new URL("../../../docs/openapi.json", import.meta.url));
const recipeCache = new Map();   // one cached read of crafting.json, refreshed when the file changes
const recipes = (DATA) => { const f = join(DATA, "reference", "crafting.json"); let m = 0; try { m = statSync(f).mtimeMs; } catch { /* none */ } const k = recipeCache.get(f); if (k && k.m === m) return k.rows; const rows = loadRecipes(DATA); recipeCache.set(f, { m, rows }); return rows; };
const query = (c) => Object.fromEntries(c.url.searchParams);
const catalog = async (DATA) => { let j = { skills: [] }; try { j = JSON.parse(readFileSync(join(DATA, "reference", "skills-catalog.json"), "utf8")); } catch { /* none yet */ } return releasedSkills(DATA, j.skills || []); };
// shop rows with the NPC's name and role apart, recipes with a picture on the product and every ingredient
const dressShop = (db, r) => { const k = shopKeeper(db, r.shop); return { ...r, npc: k.npc, role: k.role, icon_url: itemPicture(db, r.item) }; };
const dressRecipe = (db, r) => ({ ...r, icon_url: itemPicture(db, r.name), ingredients: (r.ingredients || []).map((i) => ({ ...i, icon_url: itemPicture(db, i.name) })) });
const SUM = (what) => `D6: ${what}, declared fields only, paged ({ total, sort, dir, rows }; ?q search, ?sort, ?dir, ?limit up to 200, ?offset).`;

export const wikiRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/wiki/formulas", summary: SUM("the documented game formulas with a sample result the hub computes"), handler: (req, res, c) => c.send(req, res, 200, wikiPage(formulaRows(), query(c), FORMULA_SPEC)) })
  .add({ method: "GET", path: "/api/wiki/osms", summary: "The OSMS Data Explorer formulas (CC BY 4.0): expression, variables, constants, conditions, worked example, contributors and the allowed words of each input.", handler: (req, res, c) => c.send(req, res, 200, osmsPage()) })
  .add({ method: "GET", path: "/api/wiki/osms/calc", summary: "One OSMS formula worked by the hub: ?id= and ?input= (JSON with values for the inputs of its example, up to 2000 characters): { id, result }.", handler: (req, res, c) => {
    const q = query(c), id = String(q.id || "").slice(0, 60), raw = String(q.input || "{}");
    let input; try { input = raw.length <= 2000 ? JSON.parse(raw) : null; } catch { input = null; }
    if (!input || typeof input !== "object") return c.send(req, res, 400, { error: "input must be a JSON object of up to 2000 characters" });
    const r = calcFormula(id, input);
    if (!r) return c.send(req, res, 404, { error: "no such formula" });
    return "error" in r ? c.send(req, res, 400, r) : c.send(req, res, 200, { id, result: r.result });
  } })
  .add({ method: "GET", path: "/api/wiki/classes", summary: SUM("jobs with their line, advancement level and skill count; parked 3rd/4th job hidden"), handler: async (req, res, c) => c.send(req, res, 200, wikiPage(classRows(await catalog(c.DATA)), query(c), CLASS_SPEC)) })
  .add({ method: "GET", path: "/api/wiki/skills", summary: SUM("skills (?job= narrows to one job); parked 3rd/4th job hidden"), handler: async (req, res, c) => { const q = query(c), rows = skillRows(await catalog(c.DATA)).filter((s) => !q.job || s.job === q.job); return c.send(req, res, 200, wikiPage(rows, q, SKILL_SPEC)); } })
  .add({ method: "GET", path: "/api/wiki/shops", summary: SUM("NPC shop rows: which shop sells which item, where, for how much (?item= is an exact item name: where is it sold)"), handler: (req, res, c) => { const q = query(c), rows = shopRows(c.DATA).filter((r) => !q.item || String(r.item).toLowerCase() === q.item.toLowerCase()), p = wikiPage(rows, q, SHOP_SPEC); return c.send(req, res, 200, { ...p, rows: p.rows.map((r) => dressShop(c.db, r)) }); } })
  .add({ method: "GET", path: "/api/wiki/crafting", summary: SUM("crafting recipes (?discipline= narrows to one)"), handler: (req, res, c) => { const q = query(c), rows = recipes(c.DATA).filter((r) => !q.discipline || r.discipline === q.discipline), p = wikiPage(rows, q, RECIPE_SPEC); return c.send(req, res, 200, { ...p, rows: p.rows.map((r) => dressRecipe(c.db, r)) }); } })
  .add({ method: "GET", path: "/api/wiki/quest-rewards", summary: SUM("items that quests reward, with the quest, its lowest level and start NPC"), handler: (req, res, c) => { const q = query(c), p = wikiPage(questRewardRows(c.db), q, QUEST_REWARD_SPEC); return c.send(req, res, 200, p); } })
  .add({ method: "GET", path: "/api/wiki/item-crafting", summary: "D6: for one item (?id= hub id or ?name=): the recipes that make it and the recipes that use it, plus the NPC shops that sell it: { name, makes, uses, sold }.", handler: (req, res, c) => {
    const q = query(c); let name = String(q.name || "").slice(0, 120);
    if (!name && Number(q.id) > 0) name = c.db.prepare("SELECT name FROM items WHERE id = ?").get(Number(q.id))?.name || "";
    if (!name) return c.send(req, res, 404, { error: "no such item" });
    const sold = shopRows(c.DATA).filter((r) => String(r.item).toLowerCase() === name.toLowerCase()).slice(0, 50).map((r) => Object.fromEntries(SHOP_SPEC.fields.map((f) => [f, r[f]])));
    const cr = craftingFor(recipes(c.DATA), name);
    // icons by name: ONE query for every name on the page (no N+1), declared field icon_url only
    const names = [...new Set([...cr.makes, ...cr.uses].flatMap((r) => [r.name, ...(r.ingredients || []).map((i) => i.name)]).filter(Boolean).map((n) => String(n)))].slice(0, 200), icons = new Map();
    if (names.length) { try { for (const r of c.db.prepare(`SELECT name, icon_url FROM items WHERE name COLLATE NOCASE IN (${names.map(() => "?").join(",")}) AND icon_url IS NOT NULL ORDER BY (game_id IS NULL) DESC, id DESC`).all(...names)) icons.set(String(r.name).toLowerCase(), r.icon_url); } catch { /* no icons */ } }
    const icon = (n) => icons.get(String(n).toLowerCase()) ?? null;
    const dress = (r) => ({ ...r, icon_url: icon(r.name), ingredients: (r.ingredients || []).map((i) => ({ ...i, icon_url: icon(i.name) })) });
    return c.send(req, res, 200, { name, makes: cr.makes.map(dress), uses: cr.uses.map(dress), sold });
  } })
  .add({ method: "GET", path: "/api/wiki/citizenship", summary: SUM("citizenship grades: level, contribution, shop and storage discounts, storage fee"), handler: (req, res, c) => c.send(req, res, 200, wikiPage(citizenshipRows(c.DATA), query(c), CITIZEN_SPEC)) })
  .add({ method: "GET", path: "/api/wiki/api", summary: SUM("our own back end: every route from docs/openapi.json (method, path, what it does)"), handler: (req, res, c) => c.send(req, res, 200, wikiPage(apiRows(API_FILE), query(c), API_SPEC)) });
