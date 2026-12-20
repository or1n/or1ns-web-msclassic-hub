import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classRows, craftingFor, formulaRows, loadRecipes, shopRows, skillRows, wikiPage, RECIPE_SPEC, SHOP_SPEC, CLASS_SPEC, FORMULA_SPEC } from "./wiki-data.mjs";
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
