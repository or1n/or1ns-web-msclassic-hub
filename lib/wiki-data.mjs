// D6: the wiki back-end pages as data. Every list is a page of declared fields with a server-side search and sort; the browser draws rows and does no maths.
//   wikiPage(rows, { q, sort, dir, limit, offset }, spec)   { total, rows } with spec.fields (declared), spec.search (keys the search reads), spec.sorts (allowed sort keys)
//   recipeRows / shopRows / skillRows / classRows / formulaRows    the row builders; craftingFor(recipes, name) for one item
// Parked jobs (3rd and 4th) never appear: ALL_JOBS leaves them out and the skill list goes through releasedSkills.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_JOBS, JOB_PARENT, classOf, tierOf } from "../formulas/jobs.mjs";
import { cleanRecipe } from "./crafting.mjs";
import * as G from "../formulas/game-formulas.mjs";
import * as T from "../formulas/game-tables.mjs";
import * as D from "../formulas/damage.mjs";

const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return fallback; } };
const cap = (v, def, max) => Math.max(1, Math.min(Math.trunc(Number(v)) || def, max));
const norm = (s) => String(s ?? "").toLowerCase();

/** @param {any[]} rows @param {{ q?: string, sort?: string, dir?: string, limit?: unknown, offset?: unknown }} q
 *  @param {{ fields: string[], search: string[], sorts: string[], defSort: string }} spec */
export function wikiPage(rows, q, spec) {
  const needle = norm(q.q).trim();
  let out = needle ? rows.filter((r) => spec.search.some((k) => norm(Array.isArray(r[k]) ? r[k].map((x) => x?.name ?? x).join(" ") : r[k]).includes(needle))) : rows.slice();
  const key = spec.sorts.includes(String(q.sort)) ? String(q.sort) : spec.defSort, dir = q.dir === "desc" ? -1 : 1;
  out.sort((a, b) => { const x = a[key], y = b[key]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir; });
  const total = out.length, off = Math.max(0, Math.trunc(Number(q.offset)) || 0);
  out = out.slice(off, off + cap(q.limit, 50, 200));
  return { total, sort: key, dir: dir < 0 ? "desc" : "asc", rows: out.map((r) => Object.fromEntries(spec.fields.map((f) => [f, r[f] ?? null]))) };
}

export const loadRecipes = (DATA) => (readJson(join(DATA, "reference", "crafting.json"), { recipes: [] }).recipes || []).map(cleanRecipe);
export const RECIPE_SPEC = { fields: ["discipline", "kind", "level", "name", "makes", "exp", "ingredients", "cost", "available"], search: ["name", "discipline", "kind", "ingredients"], sorts: ["name", "discipline", "kind", "level", "exp", "cost"], defSort: "level" };

/** Recipes that make an item and recipes that use it (exact name, case-insensitive). */
export function craftingFor(recipes, name) {
  const n = norm(name), pick = (r) => Object.fromEntries(RECIPE_SPEC.fields.map((f) => [f, r[f] ?? null]));
  return { makes: recipes.filter((r) => norm(r.name) === n).map(pick), uses: recipes.filter((r) => (r.ingredients || []).some((i) => norm(i.name) === n)).map(pick) };
}

export function shopRows(DATA) {
  const j = readJson(join(DATA, "reference", "npc-shops.json"), { shops: [] });
  return (j.shops || []).filter((s) => s.active !== false).flatMap((s) => (s.items || []).map((it) => ({ town: s.town ?? null, shop: s.title ?? null, map: s.map ?? null, price_set: s.price_set ?? null, item: it.name, price: it.price ?? null, rank: it.rank ?? null, gender: it.gender ?? null })));
}
export const SHOP_SPEC = { fields: ["town", "shop", "map", "price_set", "item", "price", "rank", "gender"], search: ["item", "shop", "town", "map"], sorts: ["item", "shop", "town", "price"], defSort: "item" };

export function skillRows(catalogSkills) {
  return (catalogSkills || []).filter((s) => !(JOB_PARENT[s.job] && !ALL_JOBS.includes(s.job))).map((s) => ({ name: s.name, job: s.job, rank: s.rank ?? null, max_level: s.max_level ?? null, cooldown: s.cooldown ?? null, duration: s.duration ?? null, prerequisite: s.prerequisite ?? null, description: s.description ?? null, icon_url: s.icon_url ?? null }));
}
export const SKILL_SPEC = { fields: ["name", "job", "rank", "max_level", "cooldown", "duration", "prerequisite", "description", "icon_url"], search: ["name", "job", "description"], sorts: ["name", "job", "rank", "max_level"], defSort: "job" };

// level to advance: first job 10 (Magician 8), second job 30 (the game's rule, FORMULAS.md "SP"); parked 3rd/4th job never listed
const ADVANCE = (job) => (tierOf(job) === 0 ? 1 : tierOf(job) === 1 ? (job === "Magician" ? 8 : 10) : tierOf(job) === 2 ? 30 : null);
export function classRows(catalogSkills) {
  const counts = new Map(); for (const s of catalogSkills || []) counts.set(s.job, (counts.get(s.job) || 0) + 1);
  return ALL_JOBS.map((job) => ({ job, class: classOf(job), tier: tierOf(job), parent: JOB_PARENT[job] ?? null, min_level: ADVANCE(job), skills: counts.get(job) || 0 }));
}
export const CLASS_SPEC = { fields: ["job", "class", "tier", "parent", "min_level", "skills"], search: ["job", "class", "parent"], sorts: ["job", "class", "tier", "min_level", "skills"], defSort: "tier" };

// A documented formula: the text the owner reads, and a real call of the hub's own function with sample inputs (the answer is computed here).
const F = (id, group, name, text, source, inputs, fn) => ({ id, group, name, formula: text, source, inputs: JSON.stringify(inputs), result: (() => { try { const r = fn(inputs); return JSON.stringify(r); } catch { return null; } })() });
export function formulaRows() {
  return [
    F("avoid", "Defence", "Base avoid", "floor(LUK/3) + floor(DEX/6) + 5", "game-formulas.mjs avoidFromStats", { luk: 90, dex: 30 }, (i) => G.avoidFromStats(i.luk, i.dex)),
    F("accuracy", "Offence", "Base accuracy", "floor((1.2 DEX + 2 Level + 0.6 LUK) x 0.25 + 15)", "game-formulas.mjs baseAccuracy", { dex: 40, level: 50, luk: 100 }, (i) => G.baseAccuracy(i.dex, i.level, i.luk)),
    F("mastery", "Offence", "Mastery factor", "(mastery level / 10 + 0.1) x 0.7", "damage.mjs masteryFactor", { level: 20 }, (i) => D.masteryFactor(i.level)),
    F("fall", "Movement", "Fall damage", "0 up to 44, else max(1, 36 - floor(336 / (n - 18)))", "game-formulas.mjs fallDamage", { n: 60 }, (i) => G.fallDamage(i.n)),
    F("walk", "Movement", "Walk speed", "125 x (min(speed, 140) + 20) / 100", "game-formulas.mjs walkSpeed", { speed: 100 }, (i) => G.walkSpeed(i.speed)),
    F("shield", "Defence", "Shield guard chance", "max(5%, W.DEF / (W.DEF + 500))", "game-formulas.mjs shieldGuardChance", { wdef: 60 }, (i) => G.shieldGuardChance(i.wdef)),
    F("exp", "Levels", "EXP to the next level", "the client's EXP table", "game-tables.mjs expToNext", { level: 50 }, (i) => T.expToNext(i.level)),
    F("death", "Levels", "EXP lost on death", "floor(EXP to next x (5 + 20 / base LUK) / 100)", "game-tables.mjs deathExpLoss", { level: 50, luk: 25 }, (i) => T.deathExpLoss(i.level, i.luk)),
    F("ap", "Levels", "Total ability points", "25 + 5 x (level - 1)", "game-tables.mjs totalAp", { level: 50 }, (i) => T.totalAp(i.level)),
    F("citizen", "Shops", "Citizen shop discount", "grade 10: 25 %, else 2 x grade + 3 %", "game-tables.mjs shopDiscountPct", { grade: 5 }, (i) => T.shopDiscountPct(i.grade)),
    F("craftlv", "Crafting", "Character level for a crafting level", "10 at crafting level 1, else 5 x crafting level", "game-tables.mjs craftCharLevel", { craft_level: 6 }, (i) => T.craftCharLevel(i.craft_level)),
    F("retrieval", "Offence", "Star retrieval", "Claw Mastery: 0 / 5 % / 9 % / 25 % at levels 0 / 1 / 5 / 20, in between linear", "game-formulas.mjs starRetrieval", { level: 10 }, (i) => G.starRetrieval(i.level)),
  ];
}
export const FORMULA_SPEC = { fields: ["id", "group", "name", "formula", "source", "inputs", "result"], search: ["name", "group", "formula"], sorts: ["name", "group"], defSort: "group" };

// Citizenship grades (T24): parsed once from the meowdb page capture into reference/citizenship.json (the capture can then be deleted); the page reads that file.
export function parseCitizenship(text) {
  const rows = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^(\d\d)([^\t]+?)(VIP DAILIES)?\t(\d+)\t([^\t]+)\t(\d+)%\t(\d+)%\t(\d+) mesos/.exec(line.trim());
    if (m) rows.push({ grade: Number(m[1]), title: m[2].trim(), level: Number(m[4]), contribution: /^[\d,]+$/.test(m[5]) ? Number(m[5].replace(/,/g, "")) : null, contribution_note: /^[\d,]+$/.test(m[5]) ? null : m[5], shop_discount: Number(m[6]), storage_discount: Number(m[7]), storage_fee: Number(m[8]), vip_dailies: !!m[3] });
  }
  return rows;
}
export function citizenshipRows(DATA) {
  const own = join(DATA, "reference", "citizenship.json"), got = readJson(own, null);
  if (got?.grades?.length) return got.grades;
  const cap = readJson(join(DATA, "reference", "meowdb.com", "pages", "citizenship.json"), null);
  const grades = parseCitizenship(cap?.visible_text);
  if (grades.length) { try { writeFileSync(own, JSON.stringify({ source: cap.url, captured_at: cap.captured_at, grades }, null, 1)); } catch { /* read-only data folder: parsed again next time */ } }
  return grades;
}
export const CITIZEN_SPEC = { fields: ["grade", "title", "level", "contribution", "contribution_note", "shop_discount", "storage_discount", "storage_fee", "vip_dailies"], search: ["title"], sorts: ["grade", "level", "contribution", "shop_discount", "storage_fee"], defSort: "grade" };

// Our own back end (T24): every route, from docs/openapi.json (written by scripts/gen-api.mjs from the route tables).
export function apiRows(file) {
  const doc = readJson(file, { paths: {} }), out = [];
  for (const [path, ops] of Object.entries(doc.paths || {})) for (const [method, op] of Object.entries(ops || {})) out.push({ method: method.toUpperCase(), path, summary: op?.summary ?? "", max_body: op?.["x-max-body"] ?? null });
  return out;
}
export const API_SPEC = { fields: ["method", "path", "summary"], search: ["path", "summary", "method"], sorts: ["path", "method"], defSort: "path" };
