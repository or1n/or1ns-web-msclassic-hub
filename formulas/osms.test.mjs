import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALC, comboBonusPct, elementMultiplier, equivalentAmount, expectedDamage, shadowPartnerHits, mesoSplit, mobExp } from "./osms.mjs";
import { baseAccuracy, monsterHitChance } from "./game-formulas.mjs";
import { CRAFT_EXP } from "./game-tables.mjs";
import { WEAPON_MULT, weaponHit, shadowPartner } from "./damage.mjs";

const doc = JSON.parse(readFileSync(new URL("./osms-formulas.json", import.meta.url), "utf8"));
const near = (a, b, d = 1e-9, message = "") => {
  if (typeof b === "number") assert.ok(Math.abs(a - b) <= d, `${message} ${a} != ${b}`);
  else if (b && typeof b === "object") { assert.deepEqual(Object.keys(a), Object.keys(b), message); for (const k of Object.keys(b)) near(a[k], b[k], d, `${message}.${k}`); }
  else assert.equal(a, b, message);
};

test("every formula in the data file is complete and its worked example is what the code computes", () => {
  assert.match(doc.credit, /CC BY 4\.0.*@Slash and @ohmi/);
  assert.deepEqual(doc.formulas.map((f) => f.id).sort(), Object.keys(CALC).sort());
  for (const f of doc.formulas) {
    for (const k of ["name", "section", "status"]) assert.ok(f[k], `${f.id} ${k}`);
    assert.ok(f.expression.length && f.contributors.length && Object.keys(f.variables).length, f.id);
    assert.equal(f.confirmedInGame, false);
    near(CALC[f.id](structuredClone(f.example.input)), f.example.output, 1e-9, f.id);
  }
});

// Figures the source states in words: checked independently of the generated examples.
test("monster hit chance matches the source's stated figures", () => {
  for (const [gap, percent] of [[0, 25.4], [20, 39.9], [50, 50.5]]) {
    const total = monsterHitChance({ playerLevel: 10 + gap, mobLevel: 10, mobAcc: 100, playerEva: 100 });
    near((total - 0.08) / 0.92, percent / 100, 0.001, `gap ${gap}`);
  }
  const floor = monsterHitChance({ playerLevel: 10, mobLevel: 10, mobAcc: 10, playerEva: 500 });
  assert.ok(floor >= 0.0984 && floor <= 0.1076, String(floor));
});

test("accuracy by class, combo, elements, partner and mesos", () => {
  assert.equal(baseAccuracy(100, 40, 20, { job: "Beginner" }), Math.floor(212 / 2.5 + 5));
  assert.equal(baseAccuracy(100, 40, 20, { job: "Warrior" }), Math.floor(212 / 2.5 + 10));
  assert.equal(baseAccuracy(100, 40, 20, { job: "Bowman" }), Math.floor(212 / 4.8 + 20));
  assert.equal(baseAccuracy(4, 40, 20, { job: "Magician", int: 100 }), Math.floor(212 / 5.1 + 20));
  assert.equal(baseAccuracy(100, 40, 20), Math.floor(212 / 4 + 15));
  assert.deepEqual([1, 2, 3, 4, 5].map((orbs) => comboBonusPct({ orbs, panicOrComa: true })), [0, 10, 30, 60, 100]);
  assert.equal(elementMultiplier(["immune", "immune"]), 0);
  assert.equal(elementMultiplier(["neutral", "neutral"]), 1);
  assert.equal(elementMultiplier(["resistant"]), 0.75);
  // second-half-only partner hits add up to the whole-cast multiplier damage.mjs uses
  near(shadowPartnerHits([100, 100], 40).reduce((a, b) => a + b) / 100, shadowPartner(30));
  assert.deepEqual(mesoSplit(100, 1), { other: 80, looter: 100 });
  assert.equal(mobExp(20, "boss"), 4 * 37);
});

test("stale values are replaced", () => {
  assert.deepEqual([CRAFT_EXP[5], CRAFT_EXP[9]], [787, 3022]);
  assert.deepEqual([WEAPON_MULT["1h sword"].swing, WEAPON_MULT["1h axe"].swing, WEAPON_MULT["1h blunt"].stab, WEAPON_MULT.wand.stab, WEAPON_MULT.crossbow.shoot, WEAPON_MULT.bow.shoot], [2, 2.6, 1.4, 2, 2.7, 2.5]);
  const shot = { stats: { dex: 100, str: 20 }, watk: 50, attack: "projectile" };
  assert.ok(weaponHit({ weapon: "crossbow", ...shot }).max > weaponHit({ weapon: "bow", ...shot }).max);
});

test("stat equivalency: the found amount gives the same damage", () => {
  const stats = { weapon: "claw", primary: 200, secondary: 60, watk: 60, masteryLevel: 10, critRate: 5, critDamage: 20 };
  const x = equivalentAmount("physical", stats, { from: "watk", delta: 1, to: "primary" });
  near(expectedDamage("physical", { ...stats, primary: 200 + x }), expectedDamage("physical", { ...stats, watk: 61 }), 1e-6);
  assert.equal(equivalentAmount("physical", { ...stats, critDamage: 0, critRate: 0 }, { from: "watk", delta: 1, to: "critRate" }), null);
});

test("totalAccuracy follows the class: magicians use INT, warriors their own divisor", async () => {
  const { totalAccuracy, baseAccuracy } = await import("./game-formulas.mjs");
  const s = { dex: 40, level: 50, luk: 100 };
  assert.equal(totalAccuracy({ ...s, job: "Magician", int: 200, direct: 3 }), baseAccuracy(40, 50, 100, { job: "Magician", int: 200 }) + 3);
  assert.equal(totalAccuracy({ ...s, job: "Warrior" }), Math.floor((48 + 100 + 60) / 2.5 + 10));
  assert.equal(totalAccuracy(s), baseAccuracy(40, 50, 100));
});
