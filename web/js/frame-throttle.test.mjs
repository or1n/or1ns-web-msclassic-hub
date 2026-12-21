import { test } from "node:test";
import assert from "node:assert/strict";
import { createThrottle } from "./frame-throttle.mjs";

test("the first call is due, then once per second", () => {
  const t = createThrottle(1000);
  assert.equal(t.due(0), true); t.mark(0);
  assert.equal(t.due(999), false);
  assert.equal(t.due(1000), true); t.mark(1000);
  assert.equal(t.due(1500), false);
});
test("reset makes the next call due at once", () => {
  const t = createThrottle(1000); t.mark(5); t.reset(); assert.equal(t.due(6), true);
});
