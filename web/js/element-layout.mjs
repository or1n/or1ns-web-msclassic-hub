// v4 element layout for the renderer (docs/OVERLAY-UX.md sections 7, 12). The maths is NOT copied: formulas/overlay-layout.mjs is the one reference
// (frozen by overlay-v4-layout-vectors.json; MWatch follows the same vectors), so the page, the tests and the reference can never drift apart.
// The relative path works in node (tests) and in the browser (/hub/js/ + ../../ = the root, where /formulas is served).
export { layoutElement, layoutDocument, placeBox } from "../../formulas/overlay-layout.mjs";

/** Icon edge in px: the reference size of an element (animation distances use it): size % of the screen height times the element scale. */
export const elementIconH = (el, H) => ((el?.parts?.icon?.size ?? 4) / 100) * H * (el?.scale ?? 1);

/** The boxes of n stacked bars inside the panel's bar box [x, y, w, h]; the gap between them is a quarter of a bar (as the layout reference assumes). */
export function barRects(box, n) {
  const [x, y, w, h] = box, count = Math.max(1, n), bh = h / (count + (count - 1) * 0.25), gap = bh * 0.25;
  return Array.from({ length: count }, (_, i) => ({ x, y: y + i * (bh + gap), w, h: bh }));
}
