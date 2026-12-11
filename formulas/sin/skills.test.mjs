import test from "node:test";
import assert from "node:assert/strict";
import { skillEffects } from "./skills.mjs";
test("max levels match meowdb", () => {
  const e = skillEffects({ clawMastery: 20, criticalThrow: 30, nimbleBody: 15, haste: 20 });
  assert.equal(e.attackPower, 20); assert.equal(e.masteryLevel, 10); assert.ok(Math.abs(e.masteryFactor - 0.77) < 1e-9);
  assert.equal(e.critRate, 0.15); assert.equal(e.critDmg, 0.35); assert.equal(e.acc, 15); assert.equal(e.hasteSpeed, 30);
});
