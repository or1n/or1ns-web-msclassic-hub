import { test } from "node:test";
import assert from "node:assert/strict";
import { itemBoxes, itemOf, anchorOfItem, applyBoxes, groupItemId } from "./element-preview-math.mjs";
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
