import { test } from "node:test";
import assert from "node:assert/strict";
import { getFps, setFps, onFps, setShed, getShed } from "./parse-rate-store.mjs";

test("store: default, clamp, subscribers hear only real changes", () => {
  assert.equal(getFps(), 10);
  const seen = []; const off = onFps((f) => seen.push(f));
  assert.deepEqual(seen, [10]);
  assert.equal(setFps(99), 30); assert.equal(setFps(30), 30); assert.equal(setFps(0), 10);
  assert.deepEqual(seen, [10, 30, 10]);
  off(); setFps(18); assert.deepEqual(seen, [10, 30, 10]);
  assert.equal(setShed(5), 2); assert.equal(getShed(), 2); setShed(0);
});
