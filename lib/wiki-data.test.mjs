import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API_SPEC, CITIZEN_SPEC, apiRows, citizenshipRows, parseCitizenship, classRows, craftingFor, formulaRows, loadRecipes, shopRows, skillRows, wikiPage, RECIPE_SPEC, SHOP_SPEC, CLASS_SPEC, FORMULA_SPEC } from "./wiki-data.mjs";
import { wikiRoutes } from "../routes-wiki.mjs";

const DATA = mkdtempSync(join(tmpdir(), "wiki-"));
mkdirSync(join(DATA, "reference"));
writeFileSync(join(DATA, "reference", "crafting.json"), JSON.stringify({ recipes: [
  { discipline: "Smithing", kind: "Materials", level: 1, name: "Bronze Ingot", exp: 3, ingredients: [{ name: "Bronze Ore", qty: 5 }], cost: 100, available: true },
  { discipline: "Smithing", kind: "Equipment", level: 2, name: "Bronze Helm", exp: 9, ingredients: [{ name: "Bronze Ingot", qty: 2 }], cost: 300, available: true, secret: "x" }] }));
writeFileSync(join(DATA, "reference", "npc-shops.json"), JSON.stringify({ shops: [{ town: "Henesys", title: "Pharmacy", map: "Henesys", items: [{ name: "Red Potion", price: 50 }] }, { title: "Closed", active: false, items: [{ name: "Ghost", price: 1 }] }] }));

test("crafting: makes and uses by item name", () => {
  const r = loadRecipes(DATA), c = craftingFor(r, "bronze ingot");
  assert.equal(c.makes.length, 1); assert.equal(c.uses[0].name, "Bronze Helm");
  assert.ok(!("secret" in c.uses[0]));
});
test("wikiPage: search, sort, page and declared fields", () => {
  const p = wikiPage(loadRecipes(DATA), { q: "bronze", sort: "cost", dir: "desc", limit: 1 }, RECIPE_SPEC);
  assert.equal(p.total, 2); assert.equal(p.rows.length, 1); assert.equal(p.rows[0].name, "Bronze Helm");
  assert.deepEqual(Object.keys(p.rows[0]), RECIPE_SPEC.fields);
  assert.equal(wikiPage(loadRecipes(DATA), { q: "bronze ore" }, RECIPE_SPEC).total, 1);   // the search reads ingredients
});
test("shops skip closed shops", () => { const s = wikiPage(shopRows(DATA), {}, SHOP_SPEC); assert.equal(s.total, 1); assert.equal(s.rows[0].item, "Red Potion"); });
test("classes hide the parked 3rd job", () => {
  const rows = wikiPage(classRows([{ job: "Assassin" }]), { limit: 200 }, CLASS_SPEC).rows.map((r) => r.job);
  assert.ok(rows.includes("Assassin") && !rows.includes("Hermit") && !rows.includes("Crusader"));
});
test("skills: parked jobs are filtered", () => { assert.equal(skillRows([{ name: "a", job: "Thief" }, { name: "b", job: "Hermit" }]).length, 1); });
test("formulas are computed on the server", () => {
  const f = wikiPage(formulaRows(), { q: "avoid" }, FORMULA_SPEC).rows[0];
  assert.equal(f.result, String(Math.floor(90 / 3) + Math.floor(30 / 6) + 5));
  assert.ok(formulaRows().every((x) => x.result !== null));
});
test("route: item-crafting answers makes, uses and shops", async () => {
  let out; const c = { DATA, db: { prepare: () => ({ get: () => ({ name: "Red Potion" }) }) }, url: new URL("http://x/api/wiki/item-crafting?id=5"), send: (_a, _b, code, body) => { out = { code, body }; return true; } };
  assert.ok(await wikiRoutes.dispatch({ method: "GET", url: "/api/wiki/item-crafting?id=5", headers: {} }, {}, "/api/wiki/item-crafting", c));
  assert.equal(out.code, 200); assert.equal(out.body.sold[0].shop, "Pharmacy");
});

test("T24: item-crafting reads icons in one query and the recipes from one cached read", async () => {
  let queries = 0; const db = { prepare: () => ({ get: () => ({ name: "Bronze Ingot" }), all: (...n) => { queries++; return n.map((x) => ({ name: x, icon_url: "/i/" + x })); } }) };
  let out; const c = { DATA, db, url: new URL("http://x/api/wiki/item-crafting?id=5"), send: (_a, _b, code, body) => { out = { code, body }; return true; } };
  assert.ok(await wikiRoutes.dispatch({ method: "GET", url: "/api/wiki/item-crafting?id=5", headers: {} }, {}, "/api/wiki/item-crafting", c));
  assert.equal(queries, 1); assert.equal(out.body.uses[0].name, "Bronze Helm"); assert.equal(out.body.makes[0].ingredients[0].icon_url, "/i/Bronze Ore");
});
test("T24: citizenship grades are parsed from the page text and kept in reference/citizenship.json", () => {
  const line = (g, t, lv, c) => g + t + "\t" + lv + "\t" + c + "\t5%\t5%\t95 mesos";
  const rows = parseCitizenship(["GRADE\tLV", line("01", "Traveler", 12, "from the quest"), line("05", "Town ResidentVIP DAILIES", 32, "4,500")].join("\n"));
  assert.equal(rows.length, 2); assert.equal(rows[0].contribution, null); assert.equal(rows[1].contribution, 4500); assert.equal(rows[1].vip_dailies, true); assert.equal(rows[1].title, "Town Resident");
  const D2 = mkdtempSync(join(tmpdir(), "wiki-c-")); mkdirSync(join(D2, "reference", "meowdb.com", "pages"), { recursive: true });
  writeFileSync(join(D2, "reference", "meowdb.com", "pages", "citizenship.json"), JSON.stringify({ url: "u", visible_text: line("02", "Visitor", 17, "1,500") }));
  assert.equal(citizenshipRows(D2)[0].grade, 2);
  assert.equal(wikiPage(citizenshipRows(D2), {}, CITIZEN_SPEC).total, 1);
  assert.ok(JSON.parse(readFileSync(join(D2, "reference", "citizenship.json"), "utf8")).grades.length === 1);   // kept, so the capture may be deleted
});
test("T24: the API page lists every route of docs/openapi.json, searchable", () => {
  const f = join(DATA, "openapi.json"); writeFileSync(f, JSON.stringify({ paths: { "/api/a": { get: { summary: "Alpha" }, put: { summary: "Put alpha" } }, "/api/b": { post: { summary: "Beta" } } } }));
  const rows = apiRows(f); assert.equal(rows.length, 3);
  const p = wikiPage(rows, { q: "beta" }, API_SPEC); assert.equal(p.total, 1); assert.equal(p.rows[0].method, "POST");
});
