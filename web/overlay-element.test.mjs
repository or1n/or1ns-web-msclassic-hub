import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutDocument } from "./js/element-layout.mjs";
import { animAt, isAnimated, cycleMs, staticState } from "./js/element-anim.mjs";
import { normalizeV4 } from "../formulas/overlay-v4.mjs";
import { renderDocument, drawElement, familyOf } from "./overlay-element.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(`../formulas/${f}`, import.meta.url), "utf8"));
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);

test("ALL frozen layout vectors (v4 elements -> px boxes) through the renderer's layout", () => {
  const cases = read("overlay-v4-layout-vectors.json").cases;
  assert.ok(cases.length >= 20);
  for (const c of cases) {
    const got = layoutDocument(normalizeV4({ v: 4, ...c.doc }), c.ctx);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(c.expect).sort(), c.name);
    for (const [id, e] of Object.entries(c.expect)) {
      e.box.forEach((n, i) => near(got[id].box[i], n, 0.02, `${c.name} ${id} box`));
      for (const [k, b] of Object.entries(e.parts)) b.forEach((n, i) => near(got[id].parts[k][i], n, 0.02, `${c.name} ${id} ${k}`));
    }
  }
});
test("ALL frozen animation vectors through the renderer's animation", () => {
  const cases = read("overlay-anim-vectors.json").cases;
  assert.ok(cases.length >= 20);
  for (const c of cases) for (const s of c.samples) {
    const g = animAt(c.anim, s.t, s.finishAt, c.iconH);
    for (const k of ["dx", "dy", "scale", "alpha"]) near(g[k], s.expect[k], 0.001, `${c.name} t=${s.t} ${k}`);
    assert.equal(g.done, s.expect.done, `${c.name} t=${s.t}`);
  }
});
test("animation helpers", () => {
  assert.equal(isAnimated({ anim: { main: { kind: "none" } } }), false);
  assert.equal(isAnimated({ anim: { main: { kind: "bob" } } }), true);
  assert.equal(isAnimated({ anim: { start: { kind: "fade", ms: 200 }, main: { kind: "none" } } }), true);
  assert.equal(cycleMs({ main: { speed: 2 } }), 500);
  assert.deepEqual(staticState(null, 5), { dx: 0, dy: 0, scale: 1, alpha: 1, done: false });
  assert.equal(staticState(100, 100).done, true);
});

// a recording 2D context: every call is kept, every property can be set
function mockCtx() {
  const calls = [], st = {};
  return { calls, st, proxy: new Proxy({}, { get: (_, k) => (k in st ? st[k] : (...a) => { calls.push([k, ...a]); return k === "measureText" ? { width: 10 } : undefined; }), set: (_, k, v) => { st[k] = v; return true; } }) };
}
const doc = (el, extra = {}) => normalizeV4({ v: 4, groups: [{ id: "alerts", mode: "individual", place: { anchor: "top-right", dx: 0, dy: 0 } }], elements: [{ id: "a", kind: "alert", group: "alerts", place: { anchor: "middle-center", dx: 0, dy: 0 }, parts: { icon: { size: 10 }, text: { str: "Recast {buff}", size: 3, at: "bottom-center" } }, ...el }], ...extra });
const translates = (m) => m.calls.filter((c) => c[0] === "translate");

test("canvas smoke: an alert draws its text and bar with the values; panels draw too", () => {
  const m = mockCtx(), d = doc({ parts: { icon: { size: 10 }, text: { str: "Recast {buff}", size: 3, at: "bottom-center" }, bar: { stat: "hp", style: "plain", at: "top-center" } } });
  const out = renderDocument(m.proxy, 1920, 1080, d, { buff: "Booster", hpPct: 0.5 }, { t: 0 });
  assert.ok(out.a.box[2] > 0);
  assert.ok(m.calls.some((c) => c[0] === "fillText" && c[1] === "Recast Booster"));
  assert.ok(m.calls.some((c) => c[0] === "fillRect"));
  const p = normalizeV4({ v: 4, groups: [{ id: "vitals", mode: "merged", flow: "column", place: { anchor: "bottom-center", dx: 0, dy: -1 } }], elements: [
    { id: "b", kind: "panel", content: "bars", group: "vitals" }, { id: "i", kind: "panel", content: "info", group: "vitals", info: { rows: ["perhour", "map"] } }, { id: "u", kind: "panel", content: "buffs", group: "vitals" }] });
  const m2 = mockCtx(), o2 = renderDocument(m2.proxy, 1920, 1080, p, { hpPct: 1, mpPct: 0.4, expPct: 0.2, info: { perhour: "1.2m" }, buffs: [{}, {}] });
  assert.deepEqual(Object.keys(o2).sort(), ["b", "i", "u"]);
  assert.ok(m2.calls.some((c) => c[0] === "fillText" && c[1] === "EXP / hour"));
});
test("the bob really moves: the element is lifted by intensity % of the icon height at half a cycle, and back at a full cycle", () => {
  const d = doc({ fx: { anim: { main: { kind: "bob", speed: 1, intensity: 100 } } } }), iconH = 0.1 * 1080;
  const at = (t) => { const m = mockCtx(); renderDocument(m.proxy, 1920, 1080, d, {}, { t }); return translates(m)[0]; };
  const t0 = at(0), t500 = at(500), t1000 = at(1000);
  near(t0[2] - t500[2], iconH, 0.01, "lift at 500 ms");
  near(t0[2], t1000[2], 0.01, "back at 1000 ms");
});
test("pulse scales, blink dims, finish removes the element, reduced motion stands still", () => {
  const pulse = doc({ fx: { anim: { main: { kind: "pulse", speed: 1, intensity: 100 } } } }), m = mockCtx();
  renderDocument(m.proxy, 1920, 1080, pulse, {}, { t: 250 });
  near(m.calls.find((c) => c[0] === "scale")[1], 1.2, 0.001, "pulse peak");
  const blink = doc({ fx: { anim: { main: { kind: "blink", speed: 1, intensity: 100 } } } }), m2 = mockCtx();
  renderDocument(m2.proxy, 1920, 1080, blink, {}, { t: 750 });
  assert.equal(m2.st.globalAlpha, 0);
  const fin = doc({ fx: { anim: { finish: { kind: "fade", ms: 400 } } } }), m3 = mockCtx();
  const out = renderDocument(m3.proxy, 1920, 1080, fin, {}, { t: 1500, finishAt: { a: 1000 } });
  assert.equal(out.a.anim.done, true); assert.equal(m3.calls.filter((c) => c[0] === "fillText").length, 0);
  const m4 = mockCtx(); renderDocument(m4.proxy, 1920, 1080, doc({ fx: { anim: { main: { kind: "bob", speed: 1, intensity: 100 } } } }), {}, { t: 500, reducedMotion: true });
  near(translates(m4)[0][2] + translates(m4)[1][2], 0, 0.001, "no lift with reduced motion");
});
test("glow sets a shadow, element opacity applies, off elements and the visible filter are skipped", () => {
  const m = mockCtx(), d = doc({ fx: { opacity: 0.5, glow: { on: true, color: "#ffd84a", strength: 100 } } });
  renderDocument(m.proxy, 1920, 1080, d, { buff: "x" });
  assert.equal(m.st.shadowColor, "#ffd84a"); assert.ok(m.st.shadowBlur > 20);
  assert.deepEqual(Object.keys(renderDocument(mockCtx().proxy, 1920, 1080, d, {}, { visible: new Set() })), []);
  assert.deepEqual(Object.keys(renderDocument(mockCtx().proxy, 1920, 1080, doc({ on: false }), {})), []);
});
test("font names map to families; the game font is the MapleUI face", () => {
  assert.match(familyOf("system"), /Segoe UI/); assert.match(familyOf("maple-game"), /MapleUI/); assert.match(familyOf("nope"), /Segoe UI/);
});
void drawElement;
