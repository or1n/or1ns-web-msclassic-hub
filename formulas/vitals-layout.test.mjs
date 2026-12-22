import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, normalize, arrange } from "./vitals-layout.mjs";

const win = { w: 1920, h: 1080 };

test("normalize fills a complete safe layout from nothing, junk or a partial", () => {
  assert.deepEqual(normalize(undefined).bars.hp, DEFAULT_LAYOUT.bars.hp);
  const L = normalize({ scale: 9999, opacity: "x", mode: "weird", together: { anchor: "nowhere", order: ["exp", "exp", "bogus"] }, bars: { hp: { w: -5, text: "loud" } } });
  assert.equal(L.scale, 300); assert.equal(L.opacity, 100); assert.equal(L.mode, "together"); assert.equal(L.together.anchor, "top-center");
  assert.deepEqual(L.together.order, ["exp", "hp", "mp", "stats"]); assert.equal(L.bars.hp.w, 60); assert.equal(L.bars.hp.text, "both");
});

test("together + vertical stacks the bars centred under each other inside a panel", () => {
  const A = arrange(normalize({}), win), ids = A.parts.map((p) => p.id);
  assert.deepEqual(ids, ["hp", "mp", "exp", "stats"]); assert.ok(A.panel);
  const [hp, mp] = A.parts; assert.equal(hp.x, mp.x); assert.ok(mp.y > hp.y + hp.h - 1);
  assert.ok(Math.abs(A.panel.x + A.panel.w / 2 - win.w / 2) <= 1);                          // top-center
  for (const p of A.parts) assert.ok(p.x >= A.panel.x && p.x + p.w <= A.panel.x + A.panel.w && p.y + p.h <= A.panel.y + A.panel.h);
});

test("horizontal puts the bars side by side on one row", () => {
  const A = arrange(normalize({ together: { orientation: "horizontal" }, stats: { show: false } }), win), [hp, mp, exp] = A.parts;
  assert.equal(hp.y, mp.y); assert.equal(mp.y, exp.y); assert.ok(mp.x >= hp.x + hp.w); assert.ok(exp.x >= mp.x + mp.w);
});

test("separate mode places each bar by its own anchor, e.g. one in the exact centre", () => {
  const A = arrange(normalize({ mode: "separate", bars: { hp: { anchor: "center", dx: 0, dy: 0 }, mp: { anchor: "bottom-left", dx: 0, dy: 0 } } }), win), hp = A.parts.find((p) => p.id === "hp"), mp = A.parts.find((p) => p.id === "mp");
  assert.ok(Math.abs(hp.x + hp.w / 2 - 960) <= 1 && Math.abs(hp.y + hp.h / 2 - 540) <= 1); assert.equal(mp.x, 0); assert.equal(mp.y + mp.h, 1080); assert.equal(A.panel, null);
});

test("switching items off removes them, and a stats grid wraps by columns", () => {
  const off = arrange(normalize({ bars: { mp: { show: false } }, stats: { items: { perHour: false, toLevel: false, gained: false, left: false } } }), win);
  assert.deepEqual(off.parts.map((p) => p.id), ["hp", "exp"]);
  const s = arrange(normalize({ stats: { items: { levelUps: true, session: true } } }), win).parts.find((p) => p.id === "stats");
  assert.equal(s.cells.length, 6); assert.equal(s.cells[1].y, s.cells[0].y); assert.ok(s.cells[2].y > s.cells[0].y);
});

test("everything grows with the window and the scale, and stays inside the window", () => {
  const small = arrange(normalize({}), { w: 1366, h: 768 }), big = arrange(normalize({ scale: 200 }), { w: 3840, h: 2160 });
  assert.ok(big.parts[0].w > small.parts[0].w * 3);
  for (const A of [small, big]) for (const p of A.parts) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= A.win.w && p.y + p.h <= A.win.h);
});

test("crisp scaling uses whole numbers, so parts never overlap through rounding; smooth keeps the fraction", () => {
  for (const h of [200, 480, 768, 1080, 1440, 2160]) {
    const A = arrange(normalize({}), { w: Math.round(h * 16 / 9), h });
    assert.equal(A.scale, Math.max(1, Math.round(h / 1080)), "whole number at " + h);
    assert.ok(Number.isInteger(A.scale));
    const rs = A.parts; for (let i = 1; i < rs.length; i++) assert.ok(rs[i].y >= rs[i - 1].y + rs[i - 1].h || rs[i].x >= rs[i - 1].x + rs[i - 1].w, "no overlap at " + h);
  }
  assert.equal(arrange(normalize({ crisp: false }), { w: 1366, h: 768 }).scale, 768 / 1080);
  assert.equal(normalize({}).crisp, true);
});

test("the default look is the game's own gauges, and an unknown look falls back to it", () => {
  assert.equal(normalize({}).style, "game"); assert.equal(normalize({ style: "maple" }).style, "maple"); assert.equal(normalize({ style: "plain" }).style, "plain"); assert.equal(normalize({ style: "weird" }).style, "game");
});

test("the manual level for the badge is a whole number from 0 to 300", async () => {
  const { normalize } = await import("./vitals-layout.mjs");
  const assert = (await import("node:assert/strict")).default;
  assert.equal(normalize({}).level, 0); assert.equal(normalize({ level: 64.4 }).level, 64); assert.equal(normalize({ level: 999 }).level, 300); assert.equal(normalize({ level: -5 }).level, 0);
});

test("show: false switches the whole readout off and survives normalize", async () => {
  const { normalize, arrange } = await import("./vitals-layout.mjs");
  assert.equal(normalize({}).show, true);
  const L = normalize({ show: false });
  assert.equal(L.show, false);
  assert.equal(arrange(L, { w: 1920, h: 1080 }).parts.length, 0);
  assert.ok(arrange(normalize({}), { w: 1920, h: 1080 }).parts.length > 0);
});
