import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { findPanel, pictureBox, crop, lumaGrid, ncc, matchPicture, combine, titleCrop } from "./minimap-panel.mjs";
import { readMap, prepareMapData } from "./map-read.mjs";
import { decodePng } from "../lib/png-lite.mjs";

// Title glyph boxes [x0, x1, y0, y1] at 2 px per game pixel, relative to the title crop: "Victoria Road" / "Ellinia" (same as map-title-reader.test.mjs).
const LINES = [
  [[2, 23, 8, 25], [26, 37, 12, 25], [40, 47, 8, 25], [50, 61, 12, 25], [64, 71, 12, 25], [74, 77, 8, 25], [80, 91, 12, 25], [100, 113, 8, 25], [116, 127, 12, 25], [130, 141, 12, 25], [144, 149, 12, 25], [152, 155, 8, 25]],
  [[2, 13, 36, 53], [16, 19, 36, 53], [22, 25, 36, 53], [28, 31, 36, 53], [34, 37, 40, 53], [40, 45, 40, 53], [48, 51, 36, 53], [54, 65, 40, 53]],
];
const MAPS = [
  { id: 101000000, name: "Ellinia", street: "Victoria Road" }, { id: 100000000, name: "Henesys", street: "Victoria Road" },
  { id: 102000000, name: "Perion", street: "Victoria Road" }, { id: 103000000, name: "Kerning City", street: "Victoria Road" },
  { id: 200000000, name: "Orbis", street: "Orbis" }, { id: 105040300, name: "Sleepywood", street: "Victoria Road" },
];
const SPRITE = (id) => new URL(`../data/sprites/map/minimap/${id}.png`, import.meta.url);

/** A frame with a panel drawn at game scale u at (px, py); the picture is `pic` (RGBA image at 1x) drawn u times bigger, or a pattern. */
function frame(W, H, px, py, u, pic, withTitle = true) {
  const data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) data.set([40 + (i % 7), 70, 40, 255], i * 4);
  const rect = (x0, y0, x1, y1, c) => { for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) if (x >= 0 && y >= 0 && x < W && y < H) data.set([...c, 255], (y * W + x) * 4); };
  const pw = pic ? Math.max(120, pic.w + 11) : 183, ph = pic ? 85 + pic.h : 197, right = px + pw * u;
  rect(px, py, right, py + ph * u, [187, 204, 221]);
  rect(px + 1.5 * u, py + 8 * u, right - 41 * u, py + 18 * u, [255, 255, 255]);           // title field
  for (let k = 0; k < 8; k++) rect(px + (6 + k * 3) * u, py + 11 * u, px + (7.5 + k * 3) * u, py + 15 * u, [0, 0, 0]);                      // "MINI MAP" lettering
  rect(right - 40.5 * u, py + 8 * u, right - 6.5 * u, py + 17 * u, [221, 153, 17]);        // WORLD tab
  rect(right - 36 * u, py + 11 * u, right - 12 * u, py + 13 * u, [255, 238, 221]);
  rect(px, py + 20 * u, right, py + 70 * u, [153, 187, 204]);                               // title zone
  rect(px + 5.5 * u, py + 72 * u, px + (5.5 + (pic ? pic.w : 172)) * u, py + (72 + (pic ? pic.h : 112)) * u, [38, 51, 44]);                // picture area
  if (pic) for (let y = 0; y < pic.h; y++) for (let x = 0; x < pic.w; x++) { const o = (y * pic.w + x) * 4, a = pic.rgba[o + 3] / 255; rect(px + (5.5 + x) * u, py + (72 + y) * u, px + (5.5 + x + 1) * u, py + (72 + y + 1) * u, [pic.rgba[o] * a, pic.rgba[o + 1] * a, pic.rgba[o + 2] * a]); }
  if (withTitle) for (const l of LINES) for (const [x0, x1, y0, y1] of l) rect(px + 50 * u + (x0 * u) / 2, py + 26 * u + (y0 * u) / 2, px + 50 * u + ((x1 + 1) * u) / 2, py + 26 * u + ((y1 + 1) * u) / 2, [255, 255, 255]);
  return { width: W, height: H, data };
}

test("findPanel finds the panel at any position and scale", () => {
  for (const [px, py, u] of [[0, 0, 2], [24, 18, 2], [10, 6, 1], [30, 12, 3]]) {
    const p = findPanel(frame(900, 700, px, py, u, null), { searchW: 700, searchH: 500 });
    assert.ok(p, `panel at ${px},${py} x${u}`);
    assert.ok(Math.abs(p.scale - u) < 0.1 * u, `scale ${p.scale}`);
    assert.ok(Math.abs(p.x - px) <= 2 * u && Math.abs(p.y - py) <= 2 * u, `origin ${p.x},${p.y} vs ${px},${py}`);
  }
});

test("no panel in a plain frame gives null", () => {
  assert.equal(findPanel(frame(300, 200, 400, 400, 1, null)), null);
});

test("picture box is the dark rectangle under the title", () => {
  const f = frame(900, 700, 20, 10, 2, null), p = findPanel(f, { searchW: 700, searchH: 500 }), b = pictureBox(f, p);
  assert.ok(b && Math.abs(b.x - (20 + 11)) <= 3 && Math.abs(b.y - (10 + 144)) <= 3 && Math.abs(b.h - 224) <= 6, JSON.stringify(b));
});

test("ncc and aspect filter", () => {
  const a = Float32Array.from({ length: 384 }, (_, i) => i % 24), b = a.map((v) => 255 - v * 3);
  assert.ok(ncc(a, a) > 0.999); assert.ok(ncc(a, b) < -0.99); assert.equal(ncc(a, new Float32Array(384)), 0);
  const img = { width: 24, height: 16, data: new Uint8ClampedArray(24 * 16 * 4).fill(255) };
  assert.deepEqual(matchPicture(img, [{ id: 1, w: 100, h: 100, sig: a }]), []);       // aspect 1.5 vs 1.0
});

test("combine: never guesses", () => {
  const byId = new Map(MAPS.map((m) => [m.id, m]));
  assert.equal(combine([], [], byId), null);
  assert.equal(combine([], [{ id: 101000000, score: 0.9 }], byId), null);                                    // picture alone below the bar
  assert.equal(combine([MAPS[0]], [{ id: 100000000, score: 0.95 }], byId), null);                            // picture firmly disagrees
  assert.equal(combine([MAPS[0]], [], byId).confidence, 0.7);
  assert.equal(combine([MAPS[0]], [{ id: 101000000, score: 0.9 }], byId).via, "title+picture");
  assert.equal(combine([MAPS[0], MAPS[1]], [{ id: 100000000, score: 0.9 }, { id: 5, score: 0.5 }], byId).id, 100000000);
  assert.equal(combine([MAPS[0], MAPS[1]], [], byId), null);
  assert.equal(combine([], [{ id: 200000000, score: 0.97 }, { id: 5, score: 0.5 }], byId).via, "picture");
  assert.equal(combine([], [{ id: 200000000, score: 0.97 }, { id: 5, score: 0.96 }], byId), null);           // too close
});

test("readMap on a synthetic frame: title only", () => {
  const data = prepareMapData(MAPS, []);
  for (const [px, py, u] of [[0, 0, 2], [20, 14, 2], [8, 4, 3]]) {
    const r = readMap(frame(1400, 1000, px, py, u, null), data);
    assert.equal(r.read?.id, 101000000, `u=${u}`); assert.equal(r.read.via, "title");
  }
  assert.equal(readMap(frame(1400, 1000, 0, 0, 2, null, false), data).read, null);
});


const has = existsSync(SPRITE(1000)) && existsSync(SPRITE(1));
test("real map sprites from the extract: picture identifies the map, title agrees", { skip: !has }, () => {
  const sig = []; const sprites = {};
  for (const id of readdirSync(new URL("../data/sprites/map/minimap/", import.meta.url)).map((f) => Number(f.replace(".png", "")))) { const im = decodePng(readFileSync(SPRITE(id))); sprites[id] = { w: im.width, h: im.height, rgba: im.data }; sig.push({ id, w: im.width, h: im.height, sig: [...lumaGrid(im)] }); }
  const maps = [...MAPS, ...sig.map((s) => ({ id: s.id, name: `Test map ${s.id}`, street: "Test" }))];
  const data = prepareMapData(maps, sig); let ok = 0, wrong = 0, n = 0;
  for (const id of Object.keys(sprites).map(Number)) {
    n++; const s = sprites[id], f = frame(1400, 1000, 12, 8, 1, { w: s.w, h: s.h, rgba: s.rgba }, false), r = readMap(f, data);
    if (r.read?.id === id) ok++; else if (r.read) wrong++;
  }
  assert.equal(wrong, 0, "no wrong map");
  console.log(`minimap sprites ${n} at 1x: read ${ok}, wrong ${wrong}, null ${n - ok - wrong} (${((ok / n) * 100).toFixed(1)} %)`);
  assert.ok(ok >= Math.floor(n * 0.85), `picture read ${ok}/${n}`);
  // the loop above is every sprite at 1x (0 wrong); here every third sprite at 2x (drawing frames is the slow part), rate and time reported
  for (const u of [2]) {
    let okU = 0, wrongU = 0, nulls = 0, ms = 0;
    let n2 = 0;
    for (const id of Object.keys(sprites).map(Number).filter((_, i) => i % 3 === 0)) {
      n2++; const s = sprites[id], W = Math.ceil(Math.max(1400, (s.w + 40) * u * 2 + 60)), H = Math.ceil(Math.max(1000, ((85 + s.h) * u + 40) / 0.55));
      const f = frame(W, H, 12, 8, u, { w: s.w, h: s.h, rgba: s.rgba }, false), t0 = performance.now(), r = readMap(f, data); ms += performance.now() - t0;
      if (r.read?.id === id) okU++; else if (r.read) wrongU++; else nulls++;
    }
    console.log(`minimap sprites ${n2}/${n} at ${u}x: read ${okU}, wrong ${wrongU}, null ${nulls} (${((okU / n2) * 100).toFixed(1)} %), ${(ms / n2).toFixed(1)} ms per read incl. panel search`);
    assert.equal(wrongU, 0, `no wrong map at ${u}x`);
  }
  // matcher alone with thousands of signatures: indexed by aspect, one read stays cheap
  { const many = []; for (let k = 0; k < 20; k++) for (const s of sig) many.push({ id: s.id + k * 1e9, w: s.w, h: s.h, sig: s.sig }); // ~7000
    const big = prepareMapData(maps, many), s0 = sprites[sig[0].id], img = { width: s0.w, height: s0.h, data: s0.rgba }, t0 = performance.now();
    for (let k = 0; k < 20; k++) matchPicture(img, big.sprites);
    const per = (performance.now() - t0) / 20; console.log(`matchPicture over ${many.length} signatures: ${per.toFixed(2)} ms per read`);
    assert.ok(per < 50, `match too slow: ${per} ms`); }
  // sprite 1000 with the "Victoria Road / Ellinia" title: the title picks Ellinia only when the picture does not firmly contradict it
  const r = readMap(frame(1400, 1000, 12, 8, 2, { w: sprites[1000].w, h: sprites[1000].h, rgba: sprites[1000].rgba }), data);
  assert.equal(r.read, null);
});

const SAMPLE = new URL("../data/research/game-captures/minimap-title-100.png", import.meta.url);
test("own capture of the panel (only when the private research folder is there)", { skip: !existsSync(SAMPLE) }, () => {
  const im = decodePng(readFileSync(SAMPLE)), p = findPanel(im, { searchW: im.width, searchH: im.height });
  assert.ok(p, "panel"); assert.ok(Math.abs(p.scale - 2) < 0.2, `scale ${p.scale}`); assert.ok(p.x <= 4 && p.y <= 4, `origin ${p.x},${p.y}`);
  const r = readMap(im, prepareMapData(MAPS, []), { panel: p });
  assert.equal(r.read?.id, 101000000);
  const b = pictureBox(im, p); assert.ok(b && b.w > 300 && b.h > 180, JSON.stringify(b));
  assert.ok(titleCrop(im, p).width > 100);
  assert.equal(crop(im, 0, 0, 10, 10, 2).width, 20);
});
