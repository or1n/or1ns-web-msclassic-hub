import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecord, rectFractions, readLabel } from "./last-read.mjs";

test("record clips the rect, computes age and fractions", () => {
  const r = readRecord({ kind: "hp", rect: { x: -5, y: 90, w: 50, h: 30 }, frame: { w: 100, h: 100 }, value: { cur: 5, max: 10 }, confidence: 1.4, at: 1000 }, 3500);
  assert.deepEqual(r.rect, { x: 0, y: 90, w: 45, h: 10 }); assert.equal(r.confidence, 1); assert.equal(r.ageMs, 2500);
  assert.deepEqual(rectFractions(r), { x: 0, y: 0.9, w: 0.45, h: 0.1 });
  assert.equal(readLabel(r), "HP 5/10 · 3 s ago");
});
test("never read: null rect, null age, empty label", () => {
  const r = readRecord({ kind: "level" }); assert.equal(r.rect, null); assert.equal(r.ageMs, null); assert.equal(readLabel(r), ""); assert.equal(rectFractions(r), null);
});
