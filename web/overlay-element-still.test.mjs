// The vitals panel is always shown and fully solid: stored effects, opacity and animations are ignored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawElement } from "./overlay-element.mjs";

function fakeCtx() {
  const seen = { alpha: [], blur: [] };
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
    set: (t, k, v) => { if (k === "globalAlpha") seen.alpha.push(v); if (k === "shadowBlur") seen.blur.push(v); t[k] = v; return true; },
  });
  return { ctx, seen };
}
test("a panel with stored opacity, glow and a finish animation draws solid and still", () => {
  const el = { id: "p", kind: "panel", show: {}, parts: {}, fx: { opacity: 0.2, glow: { on: true, color: "#ffffff", strength: 100 }, anim: { start: { kind: "fade", ms: 500 }, finish: { kind: "fade", ms: 100 } } } };
  const { ctx, seen } = fakeCtx();
  const a = drawElement(ctx, el, { box: [0, 0, 10, 10], parts: {} }, 1920, 1080, {}, 10, 0);
  assert.equal(a.done, false); assert.equal(a.alpha, 1);
  assert.deepEqual(seen.alpha, [1]); assert.deepEqual(seen.blur, []);
});
