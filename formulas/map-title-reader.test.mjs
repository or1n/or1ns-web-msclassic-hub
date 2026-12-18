import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { shapeOf, shapesOf, segment, textMask, classify, shapeDistance, matchShape, readMapTitle } from "./map-title-reader.mjs";
import { decodePng } from "../lib/png-lite.mjs";

// Glyph boxes [x0, x1, y0, y1] measured on an own capture of the minimap title at 100 % (2x pixels): "Victoria Road" / "Ellinia".
const LINES = [
  [[2, 23, 8, 25], [26, 37, 12, 25], [40, 47, 8, 25], [50, 61, 12, 25], [64, 71, 12, 25], [74, 77, 8, 25], [80, 91, 12, 25], [100, 113, 8, 25], [116, 127, 12, 25], [130, 141, 12, 25], [144, 149, 12, 25], [152, 155, 8, 25]],
  [[2, 13, 36, 53], [16, 19, 36, 53], [22, 25, 36, 53], [28, 31, 36, 53], [34, 37, 40, 53], [40, 45, 40, 53], [48, 51, 36, 53], [54, 65, 40, 53]],
];
const W = 170, H = 62;
function image(lines) {
  const data = new Uint8ClampedArray(W * H * 4).fill(0);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 153; data[i * 4 + 1] = 187; data[i * 4 + 2] = 204; data[i * 4 + 3] = 255; }
  for (const l of lines) for (const [x0, x1, y0, y1] of l) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = 255; }
  return { width: W, height: H, data };
}
const MAPS = [
  { id: 1, name: "Ellinia", street: "Victoria Road" }, { id: 2, name: "Henesys", street: "Victoria Road" },
  { id: 3, name: "Perion", street: "Victoria Road" }, { id: 4, name: "Kerning City", street: "Victoria Road" },
  { id: 5, name: "Orbis", street: "Orbis" }, { id: 6, name: "Sleepywood", street: "Victoria Road" },
];

test("shape classes follow the letter shapes", () => {
  assert.equal(shapeOf("b"), "T"); assert.equal(shapeOf("g"), "D"); assert.equal(shapeOf("j"), "TDn"); assert.equal(shapeOf("m"), "xw");
  assert.deepEqual(shapesOf("a b"), ["x", " ", "T"]);
});

test("white mask ignores the shadow and the blue background", () => {
  const im = image([[[1, 3, 1, 3]]]); const m = textMask(im, 185);
  assert.equal(m.reduce((a, b) => a + b, 0), 9);
});

test("segment finds two lines and the glyph boxes", () => {
  const im = image(LINES), lines = segment(textMask(im, 185), W, H);
  assert.equal(lines.length, 2); assert.equal(lines[0].glyphs.length, 12); assert.equal(lines[1].glyphs.length, 8);
  assert.equal(classify(lines[0]).filter((c) => c === " ").length, 1);
});

test("a read title gives exactly one map when street and name agree", () => {
  const r = readMapTitle(image(LINES), MAPS);
  assert.deepEqual(r.candidates.map((c) => c.id), [1]);
});

test("nothing readable gives no candidates (never a guess)", () => {
  assert.deepEqual(readMapTitle(image([]), MAPS).candidates, []);
  assert.deepEqual(matchShape(["T", "T", "T", "T", "T", "T"], MAPS), []);
});

test("shape distance: widths cost less than classes", () => {
  assert.equal(shapeDistance(["T", "x"], ["T", "x"]), 0);
  assert.ok(shapeDistance(["Tn"], ["T"]) < shapeDistance(["D"], ["T"]));
});

test("own capture (only when the private research folder is there)", { skip: !existsSync(new URL("../data/research/game-captures/minimap-title-100.png", import.meta.url)) }, () => {
  const im = decodePng(readFileSync(new URL("../data/research/game-captures/minimap-title-100.png", import.meta.url)));
  const x0 = 100, y0 = 52, w = 180, h = 62, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) d[(y * w + x) * 4 + c] = im.data[((y + y0) * im.width + x + x0) * 4 + c];
  assert.deepEqual(readMapTitle({ width: w, height: h, data: d }, MAPS).candidates.map((c) => c.id), [1]);
});
