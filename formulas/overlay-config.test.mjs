import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeOverlay, mergeOverlay, clampFps, FPS_DEFAULT } from "./overlay-config.mjs";
import { costShare, fitFps, periodMs, mapFps } from "./parse-rate.mjs";

test("clampFps: 1 to 10, whole, default for junk", () => {
  assert.equal(clampFps(0), 1); assert.equal(clampFps(99), 10); assert.equal(clampFps(4.6), 5);
  for (const v of [null, "", undefined, "x", NaN]) assert.equal(clampFps(v), FPS_DEFAULT);
});
test("defaults for nothing and for junk", () => {
  for (const r of [null, undefined, 5, [], "x"]) { const o = normalizeOverlay(r); assert.equal(o.v, 2); assert.equal(o.design, null); assert.equal(o.parts.buffs.on, true); assert.equal(o.parseFps, 5); assert.ok(!o.legacy); }
});
test("migration: old design + hpmpDesign keeps both, the one design wins", () => {
  const d = { text: "a", x: 1 }, h = { text: "b", x: 2 };
  const o = normalizeOverlay({ updated_at: "t", design: d, hpmpDesign: h });
  assert.deepEqual(o.design, d); assert.deepEqual(o.legacy.hpmpDesign, h); assert.equal(o.updated_at, "t"); assert.ok(!("hpmpDesign" in o));
  assert.ok(!normalizeOverlay({ design: d, hpmpDesign: d }).legacy);
  assert.deepEqual(normalizeOverlay({ hpmpDesign: h }).design, h);
  assert.deepEqual(normalizeOverlay(o), o);
});
test("merge: partial posts, rate clamp, old hpmpDesign post", () => {
  const s = normalizeOverlay({ design: { text: "a" }, parseFps: 3 });
  assert.equal(mergeOverlay(s, { parseFps: 50 }).parseFps, 10);
  assert.deepEqual(mergeOverlay(s, { parseFps: 7 }).design, { text: "a" });
  assert.equal(mergeOverlay(s, { parts: { buffs: { on: false } } }).parts.buffs.on, false);
  assert.deepEqual(mergeOverlay(s, { hpmpDesign: { text: "z" } }).design, { text: "z" });
  assert.equal(mergeOverlay(null, {}).parseFps, 5);
});
test("parse rate cost and fit", () => {
  assert.equal(costShare(20, 10), 0.2); assert.equal(costShare(0, 10), 0); assert.equal(costShare("x", 5), 0);
  assert.deepEqual(fitFps(10, 20), { fps: 10, lowered: false });
  assert.deepEqual(fitFps(10, 100), { fps: 5, lowered: true });
  assert.equal(fitFps(10, 5000).fps, 1);
  assert.equal(periodMs(10), 100); assert.equal(periodMs(1), 1000); assert.equal(mapFps(10), 2); assert.equal(mapFps(1), 1);
});
