import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate } from "./overlay-triggers.mjs";

const vectors = JSON.parse(readFileSync(new URL("./overlay-trigger-vectors.json", import.meta.url), "utf8"));
for (const c of vectors.cases) {
  test(`trigger vector: ${c.name}`, () => {
    let prev = null;
    c.steps.forEach((s, n) => {
      const r = evaluate(c.aura, s.readings, s.now, prev);
      assert.equal(r.active, s.expect, `${c.name} step ${n}`);
      prev = r.state;
    });
  });
}
test("since stays while active, resets when inactive", () => {
  const a = { kind: "hp", trigger: { when: "below", pct: 30, hyst: 0 } };
  const r1 = evaluate(a, { hp: { pct: 5 } }, 100), r2 = evaluate(a, { hp: { pct: 5 } }, 900, r1.state), r3 = evaluate(a, { hp: { pct: 90 } }, 950, r2.state);
  assert.equal(r1.since, 100); assert.equal(r2.since, 100); assert.equal(r3.since, null);
});
for (const c of vectors.v4cases) {
  test(`trigger vector (v4 element): ${c.name}`, () => {
    let prev = null;
    c.steps.forEach((s, n) => {
      const r = evaluate(c.aura, s.readings, s.now, prev);
      assert.equal(r.active, s.expect, `${c.name} step ${n}`);
      prev = r.state;
    });
  });
}
