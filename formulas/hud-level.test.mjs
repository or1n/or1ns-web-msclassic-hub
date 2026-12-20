// The level reader on pictures composed from the game's own level glyphs over the status bar's own background (the real bar picture), at 1x.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode } from "../tools/png.mjs";
import { readLevel } from "./hud-level.mjs";

const HUB = fileURLToPath(new URL("../", import.meta.url)), ui = (p) => join(HUB, "data/sprites/ui/", p);
const glyphs = {}; for (let d = 0; d <= 9; d++) { const g = decode(ui(`StatusBar/lvNumber/${d}.png`)); glyphs[String(d)] = { w: g.w, h: g.h, rgba: g.rgba }; }
const bar = decode(ui("StatusBar/canvas_backgrnd1.png"));

/** The bar picture with a level drawn at (x, y). */
function frameWith(level, x, y, gap = 0) {
  const img = new Uint8Array(bar.rgba); let cx = x;
  for (const c of String(level)) { const g = glyphs[c]; for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { const gi = (j * g.w + i) * 4; if (g.rgba[gi + 3] < 128) continue; const pi = ((y + j) * bar.w + cx + i) * 4; for (let k = 0; k < 3; k++) img[pi + k] = g.rgba[gi + k]; img[pi + 3] = 255; } cx += g.w + gap; }
  return img;
}

test("reads one, two and three digit levels exactly", () => {
  for (const lv of [7, 30, 99, 120, 200]) { const r = readLevel(frameWith(lv, 30, 20), bar.w, bar.h, { x: 30, y: 20, w: 40 }, glyphs); assert.equal(r?.level, lv); }
});
test("finds the number when the box starts a pixel off", () => {
  assert.equal(readLevel(frameWith(64, 31, 20), bar.w, bar.h, { x: 30, y: 20, w: 40 }, glyphs)?.level, 64);
});
test("an empty bar is unknown, not a guess", () => {
  assert.equal(readLevel(bar.rgba, bar.w, bar.h, { x: 100, y: 20, w: 40 }, glyphs), null);
});
