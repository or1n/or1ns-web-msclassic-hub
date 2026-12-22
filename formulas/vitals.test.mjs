import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prepareFonts, whiteness, scanFrame, readVitals, parseVitals } from "./vitals.mjs";

const file = fileURLToPath(new URL("../data/game/vitals-fonts.json", import.meta.url));
const have = existsSync(file);
const fonts = have ? prepareFonts(JSON.parse(readFileSync(file, "utf8"))) : [];
const W = 1366, H = 768;

/** A game-like picture: a dark scene, a red HP gauge and a blue MP gauge, and the numbers drawn with the game's fonts. */
function frame({ hp = "1234/5678", mp = "890/1234", exp = "12,345,678[45.67%]", mpBelow = true } = {}) {
  const px = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) px.set([30 + (i % 17), 34, 40, 255], i * 4);
  const rect = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px.set([...c, 255], (j * W + i) * 4); };
  const text = (fontName, x, y, s) => { const f = fonts.find((q) => q.name === fontName); let cx = x; for (const ch of s) { const g = f.byCh.get(ch); for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.ink[j * g.w + i]) px.set([255, 255, 255, 255], ((y + g.oy + j) * W + cx + g.ox + i) * 4); cx += g.w; } };
  rect(600, 695, 171, 13, [170, 30, 30]); rect(600, 711, 171, 13, [30, 60, 170]); rect(300, 750, 760, 8, [200, 160, 40]);
  if (hp) text("mainbar-gauge", 640, 696, hp); if (mp) text("mainbar-gauge", mpBelow ? 640 : 730, mpBelow ? 712 : 696, mp); if (exp) text("mainbar-exp", 520, 748, exp);
  return px;
}
/** The picture as a bigger window shows it once the page brings it back to the game's size: the game draws its pixels s times bigger (a pixel becomes a block, 2.8 times at 4K),
 *  and the page averages that down again. The phase is not a whole pixel, so some strokes are shared between two pixels. */
function rescale(px, s) {
  const out = new Uint8Array(W * H * 4), off = 0.37, step = 4;                   // each output pixel averages a (4 x 4) grid of samples of the enlarged picture
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let sum = 0; for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) { const bx = (x + off + (i + 0.5) / step) * s, by = (y + off + (j + 0.5) / step) * s; sum += px[(Math.min(H - 1, Math.floor(by / s)) * W + Math.min(W - 1, Math.floor(bx / s))) * 4 + c]; }
    out[(y * W + x) * 4 + c] = sum / (step * step); out[(y * W + x) * 4 + 3] = 255;
  }
  return out;
}

test("HP, MP and EXP are found and read exactly, with no position given", { skip: !have }, () => {
  const f = scanFrame(frame(), W, H, fonts), v = f.vitals;
  assert.deepEqual([v.hp?.cur, v.hp?.max], [1234, 5678]);
  assert.deepEqual([v.mp?.cur, v.mp?.max], [890, 1234]);
  assert.deepEqual([v.exp?.cur, v.exp?.pct], [12345678, 45.67]);
});

test("HP and MP side by side: the left one is HP, and the gauge colour decides when the places say otherwise", { skip: !have }, () => {
  const v = scanFrame(frame({ mpBelow: false }), W, H, fonts).vitals;
  assert.equal(v.hp?.cur, 1234); assert.equal(v.mp?.cur, 890);
});

test("a picture that was enlarged and brought back (blur, shifted pixels) is still read", { skip: !have }, () => {
  const v = scanFrame(rescale(frame(), 2.8), W, H, fonts).vitals;
  assert.deepEqual([v.hp?.cur, v.hp?.max, v.mp?.cur, v.exp?.cur], [1234, 5678, 890, 12345678]);
});

test("once found, the places are read again each picture, and a changed number is read", { skip: !have }, () => {
  const f = scanFrame(frame(), W, H, fonts), next = frame({ hp: "1200/5678", mp: "880/1234", exp: "12,346,012[45.69%]" });
  const r = readVitals(whiteness(next, W, H), W, H, f.boxes, fonts);   // the picture is clean: the strict levels
  assert.deepEqual([r.hp?.cur, r.mp?.cur, r.exp?.cur, r.exp?.pct], [1200, 880, 12346012, 45.69]);
});

test("a picture without the status bar gives nothing, not a wrong number", { skip: !have }, () => {
  const px = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) px.set([90, 120, 80, 255], i * 4);
  const v = scanFrame(px, W, H, fonts).vitals; assert.deepEqual([v.hp, v.mp, v.exp], [null, null, null]);
});

test("EXP drawn in two colours comes as two lines on one row and is put together", () => {
  const L = (text, x, y, w) => ({ text, font: "mainbar-exp", score: 0.9, box: { x, y, w, h: 9 } });
  const v = parseVitals([L("409,539", 500, 740, 44), L("[57.70%]", 548, 740, 50)]);
  assert.deepEqual([v.exp?.cur, v.exp?.pct], [409539, 57.7]);
  assert.equal(parseVitals([L("409,539", 500, 740, 44), L("57.70", 548, 700, 40)]).exp, null);   // another row: not the same line
  assert.deepEqual([parseVitals([L("409,539[57.70", 500, 740, 90)]).exp?.pct], [57.7]);
});

const line = (text, x, w, font = "mainbar-gauge") => ({ text, font, score: 0.8, box: { x, y: 278, w, h: 9 } });

test("an EXP below a thousand, drawn as a number and a separate percent, is read", () => {
  const v = parseVitals([line("877", 748, 19), line("0.12%", 772, 31, "statusbar-gauge"), line("14885801", 868, 48)]);
  assert.deepEqual([v.exp?.cur, v.exp?.pct], [877, 0.12]);
});

test("a one digit EXP right after a level is read, a stray digit far from the percent is not", () => {
  assert.equal(parseVitals([line("0", 760, 6), line("0.00%", 772, 31)]).exp?.cur, 0);
  assert.equal(parseVitals([line("7", 720, 6), line("0.00%", 772, 31)]).exp, null);
});

test("game-font picture: a short EXP number with the percent apart from it is found", { skip: !have }, () => {
  const px = frame({ exp: "" }), f = fonts.find((q) => q.name === "mainbar-exp");
  for (const [s, x0] of [["877", 520], ["0.12%", 544]]) { let cx = x0; for (const ch of s) { const g = f.byCh.get(ch); for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.ink[j * g.w + i]) px.set([255, 255, 255, 255], ((748 + g.oy + j) * W + cx + g.ox + i) * 4); cx += g.w; } }
  const v = scanFrame(px, W, H, fonts).vitals;
  assert.deepEqual([v.exp?.cur, v.exp?.pct], [877, 0.12]);
});
