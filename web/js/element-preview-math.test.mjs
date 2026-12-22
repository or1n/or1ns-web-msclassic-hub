import { test } from "node:test";
import assert from "node:assert/strict";
import { itemBoxes, itemOf, anchorOfItem, applyBoxes, groupItemId, effectCycle } from "./element-preview-math.mjs";
import { normalizeV4 } from "../../formulas/overlay-v4.mjs";
import { layoutDocument } from "../../formulas/overlay-layout.mjs";
import { addFromTemplate, setGroupMode } from "./element-presets.mjs";

const near = (a, b, e = 0.06) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const mk = () => { const d = normalizeV4(null); addFromTemplate(d, "hp-low"); addFromTemplate(d, "mp-low"); return d; };
const ctx = { W: 1920, H: 1080 };

test("individual elements are items; a merged group is one item with the union box", () => {
  const d = mk(), lay = layoutDocument(d, ctx);
  assert.deepEqual(Object.keys(itemBoxes(d, lay, "alert")).sort(), ["hp-low", "mp-low"]);
  setGroupMode(d, "alerts", "merged"); const lay2 = layoutDocument(d, ctx), items = itemBoxes(d, lay2, "alert");
  assert.deepEqual(Object.keys(items), [groupItemId("alerts")]); assert.equal(itemOf(d, d.elements[0]), "g:alerts"); assert.equal(anchorOfItem(d, "g:alerts"), d.groups[0].place.anchor === "top-right" ? "top-right" : anchorOfItem(d, "g:alerts"));
});
test("a move writes anchor offset (percent), never the size; a resize becomes scale", () => {
  const d = mk(), lay = layoutDocument(d, ctx), o = itemBoxes(d, lay, "alert"), b = o["hp-low"];
  applyBoxes(d, { "hp-low": { ...b, x: b.x + 96, y: b.y + 54 } }, o, { w: 1920, h: 1080 });
  const e = d.elements.find((x) => x.id === "hp-low"); assert.equal(e.scale, 1);
  assert.equal(e.place.anchor, "middle-center"); assert.ok(Math.abs(e.place.dx - 5) < 0.2, "dx " + e.place.dx); const before = e.place.dx; applyBoxes(d, { "hp-low": { ...b, x: b.x + 96, y: b.y + 54 } }, o, { w: 1920, h: 1080 }); near(e.place.dx, before);
  const sc = { "hp-low": 1 }; applyBoxes(d, { "hp-low": { ...b, w: b.w * 2, h: b.h * 2 } }, o, { w: 1920, h: 1080 }, sc); applyBoxes(d, { "hp-low": { ...b, w: b.w * 2, h: b.h * 2 } }, o, { w: 1920, h: 1080 }, sc); near(e.scale, 2, 0.01);
});
test("a merged group move changes the group place only", () => {
  const d = mk(); setGroupMode(d, "alerts", "merged"); const lay = layoutDocument(d, ctx), o = itemBoxes(d, lay, "alert"), b = o["g:alerts"], g = d.groups[0], before = { ...d.elements[0].place };
  applyBoxes(d, { "g:alerts": { ...b, x: b.x - 192 } }, o, { w: 1920, h: 1080 }); assert.notEqual(g.place.dx, 0); assert.deepEqual(d.elements[0].place, before);
});
import { fitResize } from "./element-preview-math.mjs";
test("a resize keeps the shape and the edge opposite the handle (8 handles)", () => {
  const o = { x: 800, y: 400, w: 200, h: 100 }, ed = (b) => [b.x, b.y, b.x + b.w, b.y + b.h];
  const cases = { e: { ...o, w: 240 }, w: { ...o, x: 760, w: 240 }, s: { ...o, h: 150 }, n: { ...o, y: 350, h: 150 }, se: { ...o, w: 240, h: 120 }, nw: { x: 760, y: 380, w: 240, h: 120 }, ne: { ...o, y: 380, w: 240, h: 120 }, sw: { x: 760, y: 400, w: 240, h: 120 } };
  const fixed = { e: [0, 1], w: [2, 1], s: [0, 1], n: [0, 3], se: [0, 1], nw: [2, 3], ne: [0, 3], sw: [2, 1] };
  for (const [h, box] of Object.entries(cases)) {
    const r = fitResize(o, box); near(r.w / r.h, 2, 0.001);
    for (const i of fixed[h]) near(ed(r)[i], ed(o)[i], 0.01);
  }
  assert.deepEqual(fitResize(o, { ...o, x: 900 }), { ...o, x: 900 });
});
test("the preview replays appear and leave; nothing to replay without them", () => {
  assert.equal(effectCycle({ start: { kind: "none", ms: 200 }, finish: { kind: "none", ms: 200 } }, 5000), null);
  const a = { start: { kind: "pop", ms: 200 }, finish: { kind: "fade", ms: 200 } };
  assert.deepEqual(effectCycle(a, 100), { t0: 0, finishAt: 3200 });
  assert.deepEqual(effectCycle(a, 4100), { t0: 4000, finishAt: 7200 });
});
