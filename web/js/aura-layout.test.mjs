import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutAura, aura2FromDesign, fillText, adaptStored, anchorFromStored, anchorToStored, textSizePct } from "./aura-layout.mjs";

const area = { w: 1920, h: 1080 }, near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const mk = (layout, parts) => ({ layout, display: { parts } });

test("icon is centred on the anchor point (centre/centre)", () => {
  const L = layoutAura(mk({ anchor: "center", dx: 0, dy: 0 }, [{ type: "icon", size: 10 }]), area);
  near(L.anchor.x, 960); near(L.anchor.y, 540); near(L.icon.w, 108);
  near(L.icon.x + L.icon.w / 2, 960); near(L.icon.y + L.icon.h / 2, 540);
});
test("top-right anchor with offset puts the icon centre at the screen's top-right plus dx,dy", () => {
  const L = layoutAura(mk({ anchor: "top-right", dx: -2, dy: 5 }, [{ type: "icon", size: 5 }]), area);
  near(L.anchor.x, 1920 - 38.4); near(L.anchor.y, 54);
  near(L.icon.x + L.icon.w / 2, L.anchor.x);
});
test("key sits at across/down percent of the icon from the icon centre", () => {
  const L = layoutAura(mk({ anchor: "center" }, [{ type: "icon", size: 10 }, { type: "key", across: 50, down: -100, dx: 10, w: 50, h: 50 }]), area);
  near(L.key.x + L.key.w / 2, 960 + 0.6 * 108); near(L.key.y + L.key.h / 2, 540 - 108); near(L.key.w, 54);
});
test("text: off by on=false, display.text=false, or missing; aligned and filled", () => {
  const t = { type: "text", str: "Recast {buff} {key}", size: 3, across: 100, align: "left" };
  const L = layoutAura(mk({ anchor: "center" }, [{ type: "icon", size: 10 }, t]), area, { values: { buff: "Booster", key: "F" }, measure: () => 200 });
  assert.equal(L.text.str, "Recast Booster F"); near(L.text.x, 960 + 108); near(L.text.w, 200);
  assert.equal(layoutAura(mk({}, [{ ...t, on: false }]), area).text, null);
  assert.equal(layoutAura({ layout: {}, display: { text: false, parts: [t] } }, area).text, null);
  assert.equal(layoutAura(mk({}, [{ type: "icon" }]), area).text, null);
});
test("anchoring to the aura frame uses percent of the frame", () => {
  const L = layoutAura(mk({ anchor: "top-left", w: 10, h: 10 }, [{ type: "text", str: "x", anchorTo: "aura", across: 50, down: 50, w: 20 }]), area);
  near(L.text.x + L.text.w / 2, 96); near(L.text.y + L.text.h / 2, 54);
});
test("sizes clamp and bad numbers fall back", () => {
  const L = layoutAura(mk({ anchor: "bogus", dx: "x", scale: 99 }, [{ type: "icon", size: 500 }, { type: "key", w: -5, across: 1e9 }]), area);
  assert.ok(L.icon.w <= 648 + 0.01); assert.ok(L.key.w >= 6); near(L.anchor.x, 0);
  assert.equal(layoutAura(mk({}, Array(20).fill({ type: "icon" })), area).bounds.w > 0, true);
});
test("fillText keeps unknown tokens", () => assert.equal(fillText("{hp} {zzz}", { hp: 5 }), "5 {zzz}"));
test("v2 adapter: linked layout gives icon+key+text; arr.text=false gives no text; non-linked is text only", () => {
  const d = { text: "{icon} Recast {buff} · press {key}", size: 3, x: 50, y: 22, arr: { on: true, text: true, icon: true, key: true, place: "left", keyPlace: "right", iconScale: 2, keyRatio: 0.5, gap: 0 } };
  let a = aura2FromDesign(d), L = layoutAura(a, area, { values: { buff: "B", key: "A" }, measure: () => 100 });
  assert.deepEqual(a.display.parts.map((p) => p.type), ["icon", "key", "text"]);
  near(L.anchor.y, 0.22 * 1080); near(L.icon.w, 115.2); assert.ok(L.key.x > L.icon.x + L.icon.w - 1); assert.ok(L.text.x >= L.icon.x + L.icon.w);
  a = aura2FromDesign({ ...d, arr: { ...d.arr, text: false } }); assert.equal(layoutAura(a, area).text, null);
  a = aura2FromDesign({ ...d, arr: { on: false } }); assert.deepEqual(a.display.parts.map((p) => p.type), ["text"]);
  assert.equal(a.effects.effect, "outline"); assert.equal(a.kind, "buff");
});

// ---- stored v3 shape (formulas/overlay-v3.mjs) ----
const stored = {
  id: "buff-alert", name: "Buff alert", on: true, kind: "buff", trigger: { source: "buff", when: "ends", buffId: "any" },
  layout: { anchor: "middle-center", dx: 0, dy: 0.5, w: "auto", h: "auto", scale: 1, flow: "row", gap: 1, rows: 1 },
  display: [{ type: "icon", on: true, anchorTo: "aura", across: 0, down: 0, dx: 0, dy: 0, w: "auto", h: "auto", src: "buff" },
    { type: "key", on: true, anchorTo: "icon", across: 0, down: 110, dx: 0, dy: 0, w: "auto", h: "auto" },
    { type: "text", on: true, anchorTo: "icon", across: 0, down: 150, dx: 0, dy: 0, w: "auto", h: "auto", text: "{buff}" }],
  effects: { font: "system", weight: 400, italic: false, size: 4.75, color: "#ffd23f", opacity: 1, effect: "none", effectColor: "#000000", effectW: 3, anim: "bob", speed: 3 },
};
test("a stored v3 aura lays out: middle-center anchor, icon centred, key and text under it", () => {
  const L = layoutAura(stored, area, { values: { buff: "Haste" } });
  near(L.anchor.x, 960); near(L.anchor.y, 540 + 0.005 * 1080);
  near(L.icon.x + L.icon.w / 2, L.anchor.x); near(L.icon.y + L.icon.h / 2, L.anchor.y);
  near(L.key.y, L.anchor.y + 1.1 * L.icon.h - L.key.h / 2); near(L.key.x + L.key.w / 2, L.anchor.x);
  assert.equal(L.text.str, "Haste"); near(L.text.px, 0.0475 * 1080); near(L.icon.w, 0.0475 * 1.4 * 1080, 1);
});
test("adaptStored is idempotent and maps opacity, font, bar stat and numeric part sizes", () => {
  const a = adaptStored({ ...stored, display: [{ type: "icon", w: 8 }, { type: "bar", stat: "mp", w: 12, h: 2 }, { type: "key", w: 50 }] });
  assert.equal(adaptStored(a), a); assert.equal(a.effects.opacity, 100); assert.equal(a.effects.font, "Segoe UI");
  assert.equal(a.display.parts[0].size, 8); assert.equal(a.display.parts[1].source, "mp"); assert.equal(a.display.parts[2].w, 50);
});
test("text size is always percent of the screen height, 0.5 to 30", () => {
  near(textSizePct(4.75), 4.75); near(textSizePct(0.1), 0.5); near(textSizePct(99), 99 / 10.8); near(textSizePct(54), 5); near(textSizePct(400), 30); near(textSizePct(undefined), 4);
});
test("anchor names convert both ways; a part switched off does not lay out", () => {
  assert.equal(anchorFromStored("middle-center"), "center"); assert.equal(anchorToStored("center"), "middle-center"); assert.equal(anchorToStored("top-right"), "top-right");
  const L = layoutAura({ ...stored, display: stored.display.map((p) => (p.type === "key" ? { ...p, on: false } : p)) }, area);
  assert.equal(L.key, null); assert.ok(L.icon);
});
test("a v2 design still renders through the same path", () => { const a = aura2FromDesign({ text: "{buff}", size: 3, x: 50, y: 22, arr: { on: true } }); assert.equal(adaptStored(a), a); assert.ok(layoutAura(a, area).icon); });
