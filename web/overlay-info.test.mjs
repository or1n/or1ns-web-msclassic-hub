import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { columnsFor, layoutGrid } from "./overlay-info.mjs";
import { layoutPanel, drawVitalsPanel, buffsRow } from "./overlay-panel.mjs";
import { drawBackdrop } from "./overlay-vitals-look.mjs";
import { LOOK, presetLook, layoutBlock } from "../formulas/vitals-look.mjs";
import { layoutBuffsRow, timeCells } from "./overlay-buffs-row.mjs";
import { gameBarMetrics } from "./overlay-bar.mjs";

test("columnsFor: 1-3 rows one line, 4 two columns, 5-6 three; fewer when narrow", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => columnsFor(n, 376)), [1, 2, 3, 2, 3, 3]);
  assert.equal(columnsFor(6, 260), 2); assert.equal(columnsFor(3, 100), 1); assert.equal(columnsFor(0, 376), 0);
});
test("layoutGrid: cells stay inside, never overlap, map is a full-width last row", () => {
  const G = layoutGrid({ rows: ["perhour", "gained", "levelups", "ttl", "left"], map: true, w: 376 });
  assert.equal(G.cols, 3); assert.equal(G.h, 48); assert.deepEqual(G.cells.at(-1), { id: "map", x: 0, y: 32, w: 376, h: 16 });
  for (const c of G.cells) assert.ok(c.x >= 0 && c.x + c.w <= 376.001 && c.y + c.h <= G.h);
  assert.ok(G.cells[1].x >= G.cells[0].x + G.cells[0].w);
});
const base = { w: 384, stats: ["hp", "mp", "exp"], rows: ["perhour", "ttl"], map: true };
test("layoutPanel: bars stack when they fit and sit side by side when the box is too low; order flips the sections", () => {
  const tall = layoutPanel({ ...base, look: presetLook("game") }), low = layoutPanel({ ...base, look: presetLook("game"), avail: 100 });
  assert.equal(new Set(tall.blocks.map((b) => b.y)).size, 3); assert.equal(new Set(low.blocks.map((b) => b.y)).size, 1); assert.ok(low.h < tall.h);
  assert.ok(tall.grid.y >= tall.blocks[2].y + tall.blocks[2].h);
  const flip = layoutPanel({ ...base, look: presetLook("game"), order: "details-first" }); assert.ok(flip.blocks[0].y >= flip.grid.y + flip.grid.h);
});
/** A canvas that records the calls and colours. */
function recorder() {
  const log = [], base = { canvas: { width: 1920 }, measureText: (t) => ({ width: String(t).length * 6 }), getTransform: () => ({ a: 1 }), createLinearGradient: () => ({ stops: [], addColorStop(_, c) { this.stops.push(c); } }) };
  const ctx = new Proxy(base, { get: (t, k) => (k in t ? t[k] : (...a) => log.push([String(k), ...a])), set: (t, k, v) => { if (k === "fillStyle" || k === "strokeStyle" || k === "globalAlpha") log.push([k, typeof v === "object" ? v.stops.join() : v]); t[k] = v; return true; } });
  return { ctx, log };
}
for (const id of Object.keys(LOOK.presets)) {
  test(`preset ${id}: its picture differs from every other preset and every colour is solid`, () => {
    const paint = (p) => {
      const r = recorder(), l = presetLook(p);
      drawBackdrop(r.ctx, { x: 0, y: 0, w: 384, h: 120 }, l, 1);
      for (const [k, v] of r.log) if (typeof v === "string" && k !== "globalAlpha") assert.match(v, /^(#[0-9a-f]{6},?)+$/i, `${p} ${v}`);
      return JSON.stringify([r.log, l.stripes, layoutBlock(l, { w: 376, k: 1, labelW: 18, valueW: 50, percentW: 20 })]);
    };
    const mine = paint(id);
    for (const other of Object.keys(LOOK.presets)) if (other !== id) assert.notEqual(paint(other), mine, other);
  });
}
test("drawVitalsPanel: a bottom panel grows upward and draws the rows and the map", () => {
  const r = recorder(), el = { kind: "panel", show: { hp: true, mp: true, exp: true, details: true, map: true, buffs: false }, details: ["perhour", "ttl"], place: { anchor: "bottom-center" }, scale: 1, parts: {}, look: presetLook("game") };
  drawVitalsPanel(r.ctx, el, { parts: { bar: [768, 800, 384, 76], text: [768, 881, 216, 101] } }, 1080, { hpPct: 1, info: { perhour: "1.2m", ttl: "0:42", map: "Town" } });
  const text = r.log.filter((c) => c[0] === "fillText").map((c) => c[1]);
  for (const t of ["EXP / hour", "1.2m", "Map", "Town"]) assert.ok(text.includes(t), t);
  const move = r.log.find((c) => c[0] === "translate"); assert.ok(move[2] <= 982 && move[2] >= 700);
});
test("layoutBuffsRow: wraps by width, panel margin inside the box", () => {
  const L = layoutBuffsRow(5, 8 + 3 * 32 + 2 * 4 + 1, 32);   // gap 4, pad 4: room for 3 per row
  assert.equal(L.per, 3); assert.equal(L.slots[3].y, 4 + 36); assert.equal(L.slots[2].x, 4 + 2 * 36); assert.equal(L.h, 2 * 32 + 4 + 8);
  assert.equal(layoutBuffsRow(0, 100, 32).slots.length, 0);
});
test("timeCells: seconds 5..59 yellow, 4..1 never, minutes white, outline never overlaps the digit", () => {
  const data = JSON.parse(readFileSync(new URL("../data/game/countdown-digits.json", import.meta.url), "utf8"));
  assert.equal(timeCells(3, data), null); assert.equal(timeCells(Number.NaN, data), null);
  const s = timeCells(30, data), m = timeCells(125, data);
  assert.equal(s.kind, "sec"); assert.equal(m.kind, "min"); assert.deepEqual(m.cells, data.minutes["2"]);
  assert.ok(s.outline.length > 0 && !s.outline.some((c) => s.cells.includes(c)));
});
test("gameBarMetrics: whole-number scale, panel margin inside the box (content 34 k)", () => {
  assert.deepEqual(gameBarMetrics(34), { k: 1, pad: 2 }); assert.deepEqual(gameBarMetrics(68), { k: 2, pad: 4 }); assert.equal(gameBarMetrics(5).k, 1);
});
test("row and column padding: taller rows, wider column gap", () => {
  const G = layoutGrid({ rows: ["perhour", "ttl"], w: 376, rowPad: 4, colPad: 30 });
  assert.equal(G.h, 20); assert.equal(G.cells[1].x, (376 - 30) / 2 + 30);
});
test("buffs row: size, spacing and padding from the look; above or below a panel stays on the screen", () => {
  const u = 1, R = buffsRow({}, presetLook("game"), u, 3);
  assert.deepEqual([R.s, R.gap, R.pad], [43.2, 5, 5]); assert.equal(layoutBuffsRow(3, R.w, R.s, R.gap, R.pad).h, R.h);
  for (const buffsAttach of ["above", "below"]) {
    const r = recorder(), el = { kind: "panel", show: { hp: true, buffs: true }, buffsAttach, parts: {}, look: presetLook("game") };
    drawVitalsPanel(r.ctx, el, { parts: { bar: [768, 1040, 384, 34], buffs: [768, 990, 120, 43] } }, 1080, { hpPct: 1, buffs: [{ left: 30 }] });
    const top = r.log.find((c) => c[0] === "translate")[2];
    assert.ok(buffsAttach === "above" ? top >= R.h : top + R.h <= 1080, `${buffsAttach} ${top}`);
  }
});
