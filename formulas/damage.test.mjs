import assert from "node:assert/strict";
import { weaponHit, spellHit, againstMob, hitsToKill, levelScale, masteryFactor, shadowPartner, elementAmp, charge, averageMult, animationMs, dps } from "./damage.mjs";
import { starDamage } from "./sin/damage.mjs";
const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} != ${b}`);

// a basic star throw is the Assassin workbook's formula: Claw Mastery 20 = mastery level 10 (M 0.77), projectile 2.5, AP 30
const w = starDamage({ wAtk: 60, luk: 200, strDex: 60, attackPower: 30 });
const h = weaponHit({ weapon: "claw", stats: { luk: 200, str: 25, dex: 35 }, watk: 60, attackPower: 30, masteryLevel: 10, attack: "projectile" });
near(h.min, w.min); near(h.max, w.max);
near(masteryFactor(10), 0.77);
// Lucky Seven: multiplier 3.0, mastery 0.5, two hits
const l7 = weaponHit({ weapon: "claw", stats: { luk: 200, str: 25, dex: 35 }, watk: 60, attackPower: 30, skillPct: 150, attack: "luckySeven" });
near(l7.max, 1.5 * 60 * (1 + (200 * 3 + 60) / 100 + 30 / 50)); assert.equal(l7.hits, 2);
// spells: floor(INT / 2) + M.ATT, x (1 + INT / 125)
near(spellHit({ int: 250, matk: 100 }).max, 225 * 3);
// meowdb examples: level gap 2 -> 1 / 1.02; gap 10 -> 1 / 1.5; Shadow Partner Lv 30 140%; Amplification Lv 30 135%; Charge Lv 30 +20%
near(levelScale(32, 30), 1 / 1.02); near(levelScale(40, 30), 1 / 1.5); near(levelScale(10, 30), 1);
near(shadowPartner(30), 1.4); near(elementAmp(30), 1.35); near(charge(30), 1.2);
near(averageMult("spear"), 2.3); near(averageMult("2h axe"), 2.6);
// defence: 1000 raw against DEF 100 = 500, cap and floor of 1
const r = againstMob({ min: 1000, max: 1000, avg: 1000, hits: 1 }, { mob: { def: 100 }, crit: { rate: 0, damage: 0 } });
assert.equal(r.hit.max, 500); assert.equal(hitsToKill(1500, r).average, 3);
assert.equal(againstMob({ min: 1e6, max: 1e6, avg: 1e6 }, {}).hit.max, 99999);
// animation: tier 6 keeps the base time; tier 4 = 800 x 14 / 16 = 700
assert.equal(animationMs(800, 6), 810); assert.equal(animationMs(800, 4), 720);
assert.equal(dps(600, 1000).casts_per_min, 100);
console.log("damage ok");
