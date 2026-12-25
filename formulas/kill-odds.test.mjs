import { test } from "node:test";
import assert from "node:assert/strict";
import { playerHitChance, killOdds } from "./kill-odds.mjs";

test("hit chance: no avoid is always hit, plenty of accuracy is 100 %, little accuracy is 0, a higher monster is harder", () => {
  assert.equal(playerHitChance({ accuracy: 10, level: 30, mobLevel: 30, mobAvoid: 0 }), 1);
  assert.equal(playerHitChance({ accuracy: 500, level: 30, mobLevel: 30, mobAvoid: 20 }), 1);
  assert.equal(playerHitChance({ accuracy: 20, level: 30, mobLevel: 30, mobAvoid: 20 }), 0);
  const even = playerHitChance({ accuracy: 60, level: 30, mobLevel: 30, mobAvoid: 20 }), taller = playerHitChance({ accuracy: 60, level: 30, mobLevel: 40, mobAvoid: 20 });
  assert.ok(even > 0 && even < 1 && taller < even, `${even} ${taller}`);
  // base = 60 x 100 / (51 x 5); spread = 0.15 + 0.2 / (1 + exp((base - 20) / 12))
  const base = 6000 / 255, spread = 0.15 + 0.2 / (1 + Math.exp((base - 20) / 12));
  assert.ok(Math.abs(even - (1 + spread - 20 / base) / (2 * spread)) < 1e-12);
  assert.equal(playerHitChance({ accuracy: 60, level: 50, mobLevel: 30, mobAvoid: 20 }), even, "a lower monster adds no gap");
});

test("kill odds: a fixed hit gives exact casts, misses and crits spread them, and the same inputs repeat", () => {
  const sure = (hp) => killOdds({ hit: { min: 60, max: 60 }, hits: 1, hitChance: 1, hp, trials: 2000 });
  assert.deepEqual(sure(50).casts, [1, 0, 0, 0]); assert.deepEqual(sure(100).casts, [0, 1, 0, 0]); assert.deepEqual(sure(150).casts, [0, 0, 1, 0]); assert.deepEqual(sure(300).casts, [0, 0, 0, 1]);
  assert.equal(sure(100).average, 2);
  const two = killOdds({ hit: { min: 60, max: 60 }, hits: 2, hitChance: 1, hp: 100, trials: 1000 }); assert.deepEqual(two.casts, [1, 0, 0, 0], "two hits of 60 kill 100 in one cast"); assert.deepEqual(killOdds({ hit: { min: 60, max: 60 }, hits: 2, hp: 130, trials: 500 }).casts, [0, 1, 0, 0]);
  const half = killOdds({ hit: { min: 100, max: 100 }, hits: 1, hitChance: 0.5, hp: 100 }); assert.ok(Math.abs(half.casts[0] - 0.5) < 0.02 && Math.abs(half.casts[1] - 0.25) < 0.02, JSON.stringify(half.casts));
  const crit = killOdds({ hit: { min: 60, max: 60 }, critMult: 2, critRate: 0.5, hits: 1, hp: 100 }); assert.ok(Math.abs(crit.casts[0] - 0.5) < 0.02);
  assert.deepEqual(killOdds({ hit: { min: 5, max: 9 }, hp: 5000 }), killOdds({ hit: { min: 5, max: 9 }, hp: 5000 }));
  const sum = (o) => o.casts.reduce((a, b) => a + b, 0) + o.never; assert.ok(Math.abs(sum(half) - 1) < 1e-9);
});

test("impossible kills and misses forever are reported, not crashed", () => {
  assert.equal(killOdds({ hit: { min: 0, max: 0 }, hp: 10 }).never, 1); assert.equal(killOdds({ hit: { min: 5, max: 5 }, hitChance: 0, hp: 10 }).average, Infinity);
});
