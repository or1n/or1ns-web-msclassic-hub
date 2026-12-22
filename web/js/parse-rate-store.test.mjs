import { test } from "node:test";
import assert from "node:assert/strict";
import { getFps, setFps, onFps } from "./parse-rate-store.mjs";

test("store: default, clamp, subscribers hear only real changes", () => {
  assert.equal(getFps(), 5);
  const seen = []; const off = onFps((f) => seen.push(f));
  assert.deepEqual(seen, [5]);
  assert.equal(setFps(99), 10); assert.equal(setFps(10), 10); assert.equal(setFps(0), 1);
  assert.deepEqual(seen, [5, 10, 1]);
  off(); setFps(4); assert.deepEqual(seen, [5, 10, 1]);
});
