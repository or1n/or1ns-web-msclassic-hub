// Run: node shared/node/game-tables.test.mjs. Expected numbers are rows of meowdb's published tables.
import assert from "node:assert/strict";
import * as T from "./game-tables.mjs";
for (const [l, e] of [[1, 15], [2, 34], [5, 135], [6, 372], [30, 95700], [50, 709716], [51, 748608], [89, 5684790], [90, 11938059], [99, 9482161548]]) assert.equal(T.expToNext(l), e, "exp " + l);
assert.equal(T.totalExp(50) + 0, 7561307);
assert.equal(T.totalExp(5), 333);
assert.equal(T.deathExpLoss(30, 4), Math.floor(95700 * 0.10)); assert.equal(Math.round(100 * 95700 * 0.1) / 100, 9570);
assert.equal(T.totalAp(50), 270); assert.equal(T.freeAp(50), 254);
assert.equal(T.sp.first(70), 61); assert.equal(T.sp.second(48), 55); assert.equal(T.sp.second(70), 121); assert.equal(T.sp.third(70), 1);   // 1 at the advancement level, then 3 a level
assert.equal(T.shopDiscountPct(5), 13); assert.equal(T.shopDiscountPct(10), 25); assert.equal(T.storageDiscountPct(5), 25); assert.equal(T.dailyContribution(5), 200); assert.equal(T.weeklyDonation(5), 1400);
assert.equal(T.citizenPrice(1000, 3), 910);
assert.equal(T.petLevel(300).level, 10); assert.equal(T.petLevel(300).toNext, 134); assert.equal(T.petLevel(30000).level, 30);
assert.equal(T.petFood(90), 100); assert.equal(T.petFeedCloseness(100), -1);
assert.equal(T.autoPotionBelow(1800, 4), 360);                                  // page example: 360 HP
assert.ok(Math.abs(T.spawnsPerHourWave() - 476.2) < 0.1);
assert.equal(T.meso.pile(10, 100), 24);
assert.equal(T.hpMp({ job: "Beginner", level: 10 }).hp, 50 + 16 * 9);
assert.equal(T.partyExp({ mobExp: 100, mobMaxHp: 1000, partyDamage: 1000, yourLevel: 50, eligibleLevels: 50, yourDamage: 1000, eligibleMembers: 1, damagers: 1 }).total, 100);
console.log("game-tables: all passed");
