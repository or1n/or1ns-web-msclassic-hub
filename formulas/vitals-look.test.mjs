import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOOK, LOOK_KEYS, normalizeLook, presetLook, layoutBlock } from "./vitals-look.mjs";

const V = JSON.parse(readFileSync(new URL("./vitals-look-vectors.json", import.meta.url), "utf8"));
test("every preset is a full valid option set and normalizing it changes nothing", () => {
  for (const id of Object.keys(LOOK.presets)) { const l = presetLook(id); assert.deepEqual(Object.keys(l).sort(), [...LOOK_KEYS].sort()); assert.deepEqual(normalizeLook(l), l); }
});
test("normalizeLook: nothing = game look, junk falls back, sizes are clamped to whole numbers, stored fields beat the preset", () => {
  assert.deepEqual(normalizeLook(undefined), presetLook("game"));
  const l = normalizeLook({ preset: "compact", labelPos: "sideways", gap: 99, labelSize: 2.4, frame: true });
  assert.equal(l.labelPos, "inside"); assert.equal(l.gap, 8); assert.equal(l.labelSize, 2); assert.equal(l.frame, true); assert.equal(l.gradient, "panel");
  assert.equal(normalizeLook({ preset: "nope" }).preset, "game");
});
test("layout vectors (shared with the C# harness)", () => { for (const c of V.cases) assert.deepEqual(layoutBlock(c.look, c.input), c.expect, c.name); });
test("layout: items stay inside the block and the gauge is never negative", () => {
  for (const c of V.cases) { const L = layoutBlock(c.look, c.input); assert.ok(L.gauge.w >= 0 && L.gauge.x >= 0 && L.h >= L.gauge.y + L.gauge.h, c.name); for (const n of ["label", "value", "percent"]) if (L[n]) assert.ok(L[n].x >= 0 && L[n].y >= 0, `${c.name} ${n}`); }
});
test("game look: label above-left, small value beside it, gauge below (34 k high); hidden items are null; top strip has no panel margin", () => {
  const g = layoutBlock(presetLook("game"), { w: 120, k: 1, labelW: 18, valueW: 44 });
  assert.equal(g.h, 34); assert.equal(g.label.y, 2); assert.ok(g.value.x > g.label.x && g.value.y > g.label.y && g.gauge.y === 16); assert.equal(g.percent, null);
  const m = layoutBlock(presetLook("minimal"), { w: 100, k: 2, labelW: 18, valueW: 44, percentW: 21 });
  assert.equal(m.label, null); assert.equal(m.value, null); assert.ok(m.percent); assert.equal(m.pad, 0); assert.equal(m.panel, false); assert.equal(m.h, 32);
});

test("MapleStory white UI: a solid preset with the same layout as the game look", () => {
  const w = presetLook("white"), g = presetLook("game");
  assert.equal(w.gradient, "white"); assert.equal(normalizeLook({ gradient: "white" }).gradient, "white");
  assert.deepEqual(layoutBlock(w, { w: 120, k: 1, labelW: 18, valueW: 44 }), layoutBlock(g, { w: 120, k: 1, labelW: 18, valueW: 44 }));
});
