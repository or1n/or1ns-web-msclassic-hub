import { test } from "node:test";
import assert from "node:assert/strict";
import { gameDurations } from "./skill-build.mjs";

test("buff lengths come from the game's level texts, in level order", () => {
  const out = gameDurations({ 0: { name: "Sword Booster", levelDesc: { h10: "MP -20; speed for 190 sec", h2: "for 110 sec" } }, 1: { name: "Slash Blast", levelDesc: { h1: "Damage 130%" } } });
  assert.deepEqual(out, { "sword-booster": [110, 190] });
});
