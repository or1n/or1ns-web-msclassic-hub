import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeOverlay as normalizeOverlayV4doc, normalizeOverlayV2, mergeOverlay, clampFps, FPS_DEFAULT, toV2 } from "./overlay-config.mjs";
import { validateV3, normalizeV3, migrateV2toV3 } from "./overlay-v3.mjs";
// The v3 document of any stored value (the pre-redesign reader); normalizeOverlay itself now returns v4 (overlay-v4.test.mjs).
const normalizeOverlay = (r) => (r && typeof r === "object" && r.v === 3 ? normalizeV3(r) : migrateV2toV3(normalizeOverlayV2(r)));
import { costShare, fitFps, periodMs, mapFps, effectiveFps } from "./parse-rate.mjs";

test("clampFps: 0 automatic, 10 to 30 whole, old 1 to 9 and junk automatic", () => {
  assert.equal(clampFps(0), 0); assert.equal(clampFps(99), 30); assert.equal(clampFps(4.6), 0); assert.equal(clampFps(14.6), 15);
  for (const v of [null, "", undefined, "x", NaN]) assert.equal(clampFps(v), FPS_DEFAULT);
});
test("defaults for nothing and for junk (v3)", () => {
  for (const r of [null, undefined, 5, [], "x"]) { const o = normalizeOverlay(r); assert.equal(o.v, 3); assert.equal(o.rev, 0); assert.equal(o.design, null); assert.equal(o.parts.buffs.on, true); assert.equal(o.parseFps, 0); assert.ok(!o.legacy); assert.equal(o.auras.length, 1); }
});
test("v2 reader: old design + hpmpDesign keeps both, the one design wins", () => {
  const d = { text: "a", x: 1 }, h = { text: "b", x: 2 };
  const o = normalizeOverlayV2({ updated_at: "t", design: d, hpmpDesign: h });
  assert.deepEqual(o.design, d); assert.deepEqual(o.legacy.hpmpDesign, h); assert.equal(o.updated_at, "t"); assert.ok(!("hpmpDesign" in o));
  assert.ok(!normalizeOverlayV2({ design: d, hpmpDesign: d }).legacy);
  assert.deepEqual(normalizeOverlayV2({ hpmpDesign: h }).design, h);
  assert.deepEqual(normalizeOverlayV2(o), o);
  const v3 = normalizeOverlay({ design: d, hpmpDesign: h });
  assert.deepEqual(v3.legacy.hpmpDesign, h); assert.equal(v3.design.text, "a"); assert.deepEqual(toV2(v3).legacy.hpmpDesign, h);
  assert.deepEqual(normalizeOverlay(v3), v3);
});
test("migration v2 to v3: design becomes default look and a Buff alert aura at the nearest anchor", () => {
  const o = normalizeOverlay({ design: { text: "{buff}", x: 90, y: 10, size: 4.75, color: "#ff0000", arr: { text: false } } });
  const a = o.auras[0];
  assert.equal(a.id, "buff-alert"); assert.equal(a.layout.anchor, "top-right"); assert.equal(a.layout.dx, -10); assert.equal(a.layout.dy, 10);
  assert.equal(o.defaults.effects.size, 4.75); assert.equal(a.effects.color, "#ff0000");
  assert.deepEqual(a.display.map((p) => p.type), ["icon", "key"]);
});
test("v3 caps: auras, parts, text, ids, colours, anchors", () => {
  const many = Array.from({ length: 80 }, (_, n) => ({ id: "a" + n, kind: "hp", display: Array.from({ length: 9 }, () => ({ type: "text", text: "x".repeat(500) })) }));
  const o = normalizeOverlay({ v: 3, auras: many });
  assert.equal(o.auras.length, 64); assert.equal(o.auras[0].display.length, 6); assert.equal(o.auras[0].display[0].text.length, 120);
  const bad = normalizeOverlay({ v: 3, auras: [{ id: "Bad Id!", kind: "zzz", layout: { anchor: "nope", dx: 9999 }, effects: { color: "red" } }, { id: "x" }, { id: "x" }] });
  assert.equal(bad.auras[0].id, "aura-1"); assert.equal(bad.auras[0].kind, "buff"); assert.equal(bad.auras[0].layout.anchor, "top-right"); assert.equal(bad.auras[0].layout.dx, 100); assert.equal(bad.auras[0].effects.color, "#ffffff");
  assert.notEqual(bad.auras[1].id, bad.auras[2].id);
});
test("validateV3 is strict: extra keys, counts, ids, colours, anchors", () => {
  const ok = { v: 3, auras: [{ id: "a", kind: "hp" }] };
  assert.ok(validateV3(ok).ok);
  assert.ok(!validateV3({ ...ok, extra: 1 }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "a", kind: "hp", boom: 1 }] }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "A", kind: "hp" }] }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "a", kind: "hp" }, { id: "a", kind: "hp" }] }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "a", kind: "hp", layout: { anchor: "x" } }] }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "a", kind: "hp", effects: { color: "red" } }] }).ok);
  assert.ok(!validateV3({ v: 3, auras: Array.from({ length: 65 }, (_, n) => ({ id: "a" + n, kind: "hp" })) }).ok);
  assert.ok(!validateV3({ v: 3, auras: [{ id: "a", kind: "hp", display: Array.from({ length: 7 }, () => ({ type: "icon" })) }] }).ok);
});
test("newer file version is refused, not rewritten", () => {
  assert.throws(() => normalizeOverlayV4doc({ v: 5 }), (e) => e.code === "newer");
  assert.equal(mergeOverlay({ v: 5 }, { parseFps: 3 }).status, 422);
});
test("merge: partial posts, rate clamp, old hpmpDesign post", () => {
  const s = normalizeOverlayV4doc({ design: { text: "a" }, parseFps: 12 });
  assert.equal(mergeOverlay(s, { parseFps: 50 }).doc.parseFps, 30);
  assert.deepEqual(mergeOverlay(s, { parseFps: 12 }).doc.design, { text: "a" });
  assert.equal(mergeOverlay(s, { parts: { buffs: { on: false } } }).doc.parts.buffs.on, false);
  assert.deepEqual(mergeOverlay(s, { hpmpDesign: { text: "z" } }).doc.design, { text: "z" });
  assert.equal(mergeOverlay(null, {}).doc.parseFps, 0);
  assert.equal(mergeOverlay(s, { parseFps: 12 }).doc.rev, 1);
});
test("merge v3: rev must match (409 with stored doc), strict 400, size 413", () => {
  const s = normalizeOverlay(null), doc = { ...s, rev: 0, auras: [{ id: "hp", kind: "hp" }] }; // a v3 body (old page) is migrated to v4
  const a = mergeOverlay(s, doc); assert.ok(a.ok); assert.equal(a.doc.rev, 1); assert.equal(a.doc.v, 4); assert.equal(a.doc.elements[0].id, "hp");
  const stale = mergeOverlay(a.doc, doc); assert.equal(stale.status, 409); assert.equal(stale.current.rev, 1);
  assert.equal(mergeOverlay(s, { ...doc, extra: 1 }).status, 400);
  assert.equal(mergeOverlay(s, { ...doc, rev: undefined }).status, 409);
  assert.equal(mergeOverlay(s, { v: 9 }).status, 422);
});
test("parse rate cost and fit", () => {
  assert.equal(costShare(20, 10), 0.2); assert.equal(costShare(0, 10), 0); assert.equal(costShare("x", 5), 0);
  assert.deepEqual(fitFps(10, 20), { fps: 10, lowered: false });
  assert.deepEqual(fitFps(20, 100), { fps: 10, lowered: true });
  assert.equal(fitFps(20, 5000).fps, 10); assert.equal(effectiveFps(0, 16), 16); assert.equal(effectiveFps(25, 12), 25); assert.equal(effectiveFps(3, 0), 10);
  assert.equal(periodMs(10), 100); assert.equal(periodMs(20), 50); assert.equal(periodMs(0), 100); assert.equal(mapFps(20), 4); assert.equal(mapFps(20, 1), 2); assert.equal(mapFps(10, 2), 1);
});

test("text size is always percent of screen height 0.5 to 30; an old pixel value above 30 is divided by 10.8 once", () => {
  const sz = (v) => normalizeOverlay({ v: 3, auras: [{ id: "a", kind: "buff", effects: { size: v } }] }).auras[0].effects.size;
  assert.equal(sz(4.75), 4.75); assert.equal(sz(0.1), 0.5); assert.equal(sz(30), 30); assert.equal(sz(54), 5); assert.equal(sz(400), 30); assert.equal(sz(undefined), 4); assert.equal(sz("x"), 4);
  assert.equal(normalizeOverlay({ v: 3 }).defaults.effects.size, 4);
});
test("bar.style: game default, maple and plain kept, junk and missing become game, validate rejects an unknown style", () => {
  const mk = (style) => ({ v: 3, auras: [{ id: "a", kind: "hp", display: [{ type: "bar", stat: "hp", ...(style === undefined ? {} : { style }) }] }] });
  const style = (s) => { const d = normalizeOverlay(mk(s)); return d.auras[0].display.find((p) => p.type === "bar").style; };
  assert.equal(style(undefined), "game"); assert.equal(style("maple"), "maple"); assert.equal(style("plain"), "plain"); assert.equal(style("sprite3d"), "game");
  assert.ok(validateV3(mk("maple")).ok); assert.ok(!validateV3(mk("sprite3d")).ok);
});
