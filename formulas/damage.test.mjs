import assert from "node:assert/strict";
import { weaponRange, luckySevenRange, vsMonster, hitsToKill, magicRange } from "./damage.mjs";
// claw: (LUK 100 x 3.6 + STR 4 + DEX 25) x 17 / 100 = 66.13 max
const r = weaponRange({ weapon: "claw", stats: { luk: 100, str: 4, dex: 25 }, watk: 17, mastery: 0.1 });
assert.equal(Math.round(r.max * 100) / 100, 66.13);
assert.equal(luckySevenRange({ luk: 100, watk: 20 }).max, 100);
const v = vsMonster(luckySevenRange({ luk: 100, watk: 20 }), { skillPct: 150, mobDef: 10 });
assert.equal(v.normal.max, 142);   // (100 - 5) x 1.5
assert.ok(hitsToKill(1000, v).average > 0);
assert.ok(magicRange({ matk: 100, int: 200, spell: 40 }).max > 0);
console.log("damage ok");
