import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeMap, sanitizeSession } from "./vitals-push.mjs";

test("map: name cleaned and capped, confidence 0..1, junk is null", () => {
  assert.deepEqual(sanitizeMap({ name: "Hidden Street Free Market <16>", confidence: 0.97 }), { name: "Hidden Street Free Market <16>", confidence: 0.97 });
  assert.equal(sanitizeMap({ name: "a".repeat(200) }).name.length, 80); assert.equal(sanitizeMap({ name: "x\u0007y", confidence: 5 }).confidence, 1);
  for (const v of [null, "x", [], { name: "" }, { name: "  " }]) assert.equal(sanitizeMap(v), null);
});
test("session: state from the list, numbers capped, unknown state is stopped", () => {
  assert.deepEqual(sanitizeSession({ state: "paused", startedAt: 1700000000000, elapsedMs: 5000 }), { state: "paused", startedAt: 1700000000000, elapsedMs: 5000 });
  assert.equal(sanitizeSession({ state: "weird" }).state, "stopped"); assert.equal(sanitizeSession({ state: "running", elapsedMs: -5 }).elapsedMs, 0); assert.equal(sanitizeSession(7), null);
});
