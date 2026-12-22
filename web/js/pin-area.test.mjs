import test from "node:test";
import assert from "node:assert/strict";
import { padArea } from "./pin-area.mjs";
test("a tight box is widened and stays inside the window", () => {
  const p = padArea({ x: 0.382, y: 0.964, w: 0.207, h: 0.036 });
  assert.ok(p.x < 0.382 && p.w > 0.207 && p.y < 0.964);
  assert.ok(p.x + p.w <= 1 + 1e-9 && p.y + p.h <= 1 + 1e-9);
  assert.equal(padArea(null), null);
});
