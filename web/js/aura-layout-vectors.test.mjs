// The shared layout vectors (formulas/overlay-layout-vectors.json): the same file is run by MWatch.Tests (C#, Core/AuraLayout.cs and AnchorBox.cs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutAura } from "./aura-layout.mjs";
import { anchorPoint, offsetFromAnchor, boxFromOffset, resizeFromAnchor, moveToPoint } from "../../../../../shared/js/anchor-box.mjs";

const V = JSON.parse(readFileSync(new URL("../../formulas/overlay-layout-vectors.json", import.meta.url), "utf8"));
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.01, `${what}: ${a} vs ${b}`);
const boxIs = (got, want, what) => { if (want === null) return assert.equal(got ?? null, null, what); ["x", "y", "w", "h"].forEach((k, i) => near(got[k], want[i], `${what}.${k}`)); };
const arr = (b) => ({ x: b[0], y: b[1], w: b[2], h: b[3] });

for (const c of V.cases) test(`layout vector: ${c.name}`, () => {
  const L = layoutAura(c.aura, c.area || V.area, { values: c.values, measure: c.measure != null ? () => c.measure : undefined });
  near(L.anchor.x, c.expect.anchor[0], "anchor.x"); near(L.anchor.y, c.expect.anchor[1], "anchor.y");
  boxIs(L.icon, c.expect.icon, "icon"); boxIs(L.key, c.expect.key, "key"); boxIs(L.bar, c.expect.bar, "bar"); boxIs(L.bounds, c.expect.bounds, "bounds");
  if (c.expect.text === null) assert.equal(L.text, null); else { boxIs(L.text, c.expect.text.box, "text"); near(L.text.px, c.expect.text.px, "text.px"); assert.equal(L.text.str, c.expect.text.str); }
});
test("anchor-box vectors", () => {
  for (const a of V.anchors) {
    const b = arr(a.box), p = anchorPoint(b, a.anchor), o = offsetFromAnchor(b, a.anchor, V.bounds);
    near(p.x, a.point[0], "point.x"); near(p.y, a.point[1], "point.y"); near(o.dx, a.offset[0], "dx"); near(o.dy, a.offset[1], "dy");
    boxIs(boxFromOffset(a.anchor, ...a.fromOffset.args.slice(0, 2), ...a.fromOffset.args.slice(2), V.bounds), a.fromOffset.box, "fromOffset");
    boxIs(resizeFromAnchor(b, a.anchor, a.resize.args[0], a.resize.args[1], V.bounds, a.resize.args[2]), a.resize.box, "resize");
    boxIs(resizeFromAnchor(b, a.anchor, a.resizeBig.args[0], a.resizeBig.args[1], V.bounds, a.resizeBig.args[2]), a.resizeBig.box, "resizeBig");
    boxIs(moveToPoint(b, a.anchor, a.move.args[0], a.move.args[1], V.bounds), a.move.box, "move");
  }
});
