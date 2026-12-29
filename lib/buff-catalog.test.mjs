import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buffCatalog, JOBS, secondsFromText, specEffects, preferGame } from "./buff-catalog.mjs";

const DATA = fileURLToPath(new URL("../data/", import.meta.url));
const have = existsSync(DATA + "game/hud.json");

test("every timed skill of the beginner and the 1st and 2nd jobs has an id, a name, a job and a picture", { skip: !have }, async () => {
  const c = await buffCatalog(DATA);
  assert.ok(c.skills.length >= 40 && c.items.length >= 30, `${c.skills.length} skills, ${c.items.length} items`);
  for (const s of c.skills) { assert.ok(s.id && s.name && JOBS[s.job], s.name); assert.match(s.icon, /^\/data\/sprites\/skills\/\d{7}\/icon\.png$/); assert.ok(s.tier <= 2); }
  assert.ok(c.skills.some((s) => s.name === "Haste" && s.jobName === "Assassin"));
  assert.ok(c.items.some((s) => s.name === "Pumpkin Pie" && s.id === 2020027));
  assert.equal(c.assets.shades.length, 16);
});

test("the 3rd job is not in the catalog", { skip: !have }, async () => {
  const c = await buffCatalog(DATA); assert.ok(c.skills.every((s) => s.tier <= 2 && JOBS[s.job]));
});

test("every buff item with a length in the game files is listed, Maplemas Ham and the crafting kits included", { skip: !have }, async () => {
  const c = await buffCatalog(DATA), n = (name) => c.items.find((x) => x.name === name);
  assert.equal(n("Maplemas Ham")?.timeSec, 600); assert.ok(n("Maplemas Ham").effects.some((e) => e.stat === "ap" && e.value === 15));
  for (const k of ["Weaponcrafting Kit", "Arcforging Kit"]) assert.equal(n(k)?.timeSec, 900, k);
  for (const k of ["Drake's Meat", "Roasted Chestnut", "Red Bean Porridge", "Snowman Transformation"]) assert.ok(n(k), k);
  assert.ok(c.items.length >= 47);
});
test("a length in an item's text is read", () => { assert.equal(secondsFromText("... by 10% for 15 minutes."), 900); assert.equal(secondsFromText("lasts 2 hours"), 7200); assert.equal(secondsFromText("no time"), 0); assert.deepEqual(specEffects({ pad: 15, time: 1 }).map((e) => e.stat), ["ap"]); });

test("the game files win over a captured card, which keeps what only it holds", () => {
  const card = { name: "A", description: "old", effects: [{ stat: "ap", value: 1 }], duration_min: 1, drops: ["d"], source: "meowdb.com + cozy.markets" };
  const out = preferGame(card, { id: 7, name: "A", description: "new", effects: [{ stat: "ap", value: 15 }], timeSec: 600 });
  assert.deepEqual([out.game_id, out.description, out.effects[0].value, out.duration_min, out.drops], [7, "new", 15, 10, ["d"]]);
  assert.equal(preferGame(card, undefined), card);
  assert.equal(preferGame(card, { id: 7, name: "A", description: "", effects: [], timeSec: null }).effects[0].value, 1);
});
