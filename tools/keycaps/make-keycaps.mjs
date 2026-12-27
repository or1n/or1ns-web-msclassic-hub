// Makes the game's keyboard keys ({key} in the Maple Watch alert) in red and blue at every scale.
//   node tools/keycaps/make-keycaps.mjs        -> data/sprites/keycaps/
// Method: every key is first made at its REAL size (1x = the game's own pixels): the tile is cut from the game's keyboard window
// picture (UI/KeyBindings/backgrnd_keyboard.png) and the label is the game's key label (KeyConfig/key/<scancode>.png) recoloured
// to the keyboard window's red or blue, at the size and place the game puts them (top left at 2, 2 on the face; long keys centred), every key keeps the shape it has in the game, and a darker
// one-pixel outline that follows the key's shape. Every other scale is made from that 1x picture by whole-pixel enlargement only (xN):
// hard pixel art, nothing smoothed.
// Node built-ins only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { inflateSync, deflateSync, crc32 } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const HUB = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(HUB, "data/sprites/ui/KeyBindings/KeyConfig/key/");
const OUT = join(HUB, "data/sprites/keycaps/");
const SCALES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];

// ---- PNG in and out ----
function decode(file) {
  const b = readFileSync(file); let p = 8, w = 0, h = 0, ct = 0; const idat = []; let plte = null, trns = null;
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === "PLTE") plte = d; else if (type === "tRNS") trns = d; else if (type === "IDAT") idat.push(d);
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct], stride = w * ch, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], s = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = out.subarray(y * stride, (y + 1) * stride), prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? row[x - ch] : 0, u = prev ? prev[x] : 0, c = prev && x >= ch ? prev[x - ch] : 0; let v = s[x];
      if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1;
      else if (f === 4) { const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      row[x] = v & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    let r, g, bl, a = 255;
    if (ct === 6) [r, g, bl, a] = out.subarray(i * 4, i * 4 + 4); else if (ct === 2) [r, g, bl] = out.subarray(i * 3, i * 3 + 3);
    else if (ct === 0) r = g = bl = out[i]; else if (ct === 4) { r = g = bl = out[i * 2]; a = out[i * 2 + 1]; }
    else { const k = out[i]; r = plte[k * 3]; g = plte[k * 3 + 1]; bl = plte[k * 3 + 2]; a = trns && k < trns.length ? trns[k] : 255; }
    rgba.set([r, g, bl, a], i * 4);
  }
  return { w, h, rgba };
}
function encode(w, h, rgba) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4, "latin1"); d.copy(o, 8); o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// ---- colours: the keyboard window's tiles are the game's own (UI/KeyBindings/backgrnd_keyboard.png); labels are recoloured ----
const FILL = { red: [255, 34, 34], blue: [0, 153, 221] };
const SPRITE_FILL = { red: [221, 85, 0], blue: [119, 204, 238] };   // the colours the label sprites are stored in
const BG = join(HUB, "data/sprites/ui/KeyBindings/backgrnd_keyboard.png");
// the keyboard window, row by row (top y of each row of keys, and the key on each tile from left to right)
const alpha = (a, b) => [...Array(b.charCodeAt(0) - a.charCodeAt(0) + 1)].map((_, i) => String.fromCharCode(a.charCodeAt(0) + i));
/** @type {Array<[number, string[]]>} */
const ROWS = [
  [30, ["Esc", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "Psc", "Slk", "Brk"]],
  [69, ["Backtick", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "Minus", "Equals", "Bksp", "Ins", "Hm", "Pup"]],
  [102, ["Tab", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "LBracket", "RBracket", "Backslash", "Del", "End", "Pdn"]],
  [135, ["Lock", ...alpha("A", "A"), "S", "D", "F", "G", "H", "J", "K", "L", "Semicolon", "Quote", "Enter"]],
  [168, ["Shift", "Z", "X", "C", "V", "B", "N", "M", "Comma", "Period", "Slash", "RShift", "Up"]],
  [201, ["Ctrl", "Win", "Alt", "Space", "RAlt", "Menu", "RCtrl", "Left", "Down", "Right"]],
];
const FACE_MIN = [244, 245, 246];

// scancode -> file name (punctuation spelled out) and the label the game shows
const KEYS = {
  2: "1", 3: "2", 4: "3", 5: "4", 6: "5", 7: "6", 8: "7", 9: "8", 10: "9", 11: "0", 12: "Minus", 13: "Equals",
  16: "Q", 17: "W", 18: "E", 19: "R", 20: "T", 21: "Y", 22: "U", 23: "I", 24: "O", 25: "P", 26: "LBracket", 27: "RBracket",
  29: "Ctrl", 30: "A", 31: "S", 32: "D", 33: "F", 34: "G", 35: "H", 36: "J", 37: "K", 38: "L", 39: "Semicolon", 40: "Quote", 41: "Backtick",
  42: "Shift", 43: "Backslash", 44: "Z", 45: "X", 46: "C", 47: "V", 48: "B", 49: "N", 50: "M", 51: "Comma", 52: "Period",
  56: "Alt", 57: "Space", 59: "F1", 60: "F2", 61: "F3", 62: "F4", 63: "F5", 64: "F6", 65: "F7", 66: "F8", 67: "F9", 68: "F10", 87: "F11", 88: "F12",
  70: "Slk", 71: "Hm", 73: "Pup", 79: "End", 81: "Pdn", 82: "Ins", 83: "Del",
};

// ---- a label (native game pixels), split into layers ----
const near = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 12;
function readLabel(file) {
  const im = decode(file), n = im.w * im.h, L = { w: im.w, h: im.h, fill: new Float32Array(n), white: new Float32Array(n), grey: new Float32Array(n), shadow: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const p = im.rgba.subarray(i * 4, i * 4 + 4), a = p[3] / 255; if (!a) continue;
    if (near(p, SPRITE_FILL.red) || near(p, SPRITE_FILL.blue)) L.fill[i] = a;
    else if (p[0] > 240 && p[1] > 240 && p[2] > 240) L.white[i] = a;
    else if (p[0] === p[1] && p[1] === p[2] && p[0] > 100) L.grey[i] = a * (p[0] / 187);
    else L.shadow[i] = a;                                            // the faint black edge (alpha 17 and 34)
  }
  return L;
}
/** The label of a key that has no sprite: letters of other sprites side by side, recoloured, one pixel apart. */
function joinLabels(parts) {
  const w = parts.reduce((s, p) => s + p.w, 0) + parts.length - 1, h = Math.max(...parts.map((p) => p.h)), L = { w, h };
  for (const k of ["fill", "white", "grey", "shadow"]) L[k] = new Float32Array(w * h);
  let x0 = 0; for (const p of parts) { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) for (const k of ["fill", "white", "grey", "shadow"]) L[k][y * w + x0 + x] = Math.max(L[k][y * w + x0 + x], p[k][y * p.w + x]); x0 += p.w - 1; }
  return L;
}
/** A small arrow made of pixels (the arrow keys). */
function arrowLabel(dir) {
  const rows = { up: ["..X..", ".XXX.", "XX.XX"], down: ["XX.XX", ".XXX.", "..X.."], left: ["..X", ".XX", "XX.", ".XX", "..X"], right: ["X..", "XX.", ".XX", "XX.", "X.."] }[dir];
  const w = rows[0].length + 2, h = rows.length + 2, L = { w, h };
  for (const k of ["fill", "white", "grey", "shadow"]) L[k] = new Float32Array(w * h);
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === "X") L.fill[(y + 1) * w + x + 1] = 1; }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!L.fill[y * w + x]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < h && xx < w && L.fill[yy * w + xx]) L.white[y * w + x] = 1; }
  return L;
}

// ---- the game's tiles, cut from the keyboard window picture (1x = the real game pixels) ----
const bg = decode(BG);
const isFace = (p) => bg.rgba[p * 4] >= FACE_MIN[0] && bg.rgba[p * 4 + 1] >= FACE_MIN[1] && bg.rgba[p * 4 + 2] >= FACE_MIN[2];
function faceRects() {                                               // every key face (a flat light area), found by flood fill
  const n = bg.w * bg.h, seen = new Uint8Array(n), out = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || !isFace(s0)) continue;
    const st = [s0]; seen[s0] = 1; let a = 1e9, b = 1e9, c = -1, d = -1, cnt = 0;
    while (st.length) { const p = st.pop(), x = p % bg.w, y = (p / bg.w) | 0; cnt++; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y);
      for (const q of [p - 1, p + 1, p - bg.w, p + bg.w]) if (q >= 0 && q < n && !seen[q] && isFace(q) && Math.abs((q % bg.w) - x) <= 1) { seen[q] = 1; st.push(q); } }
    if (cnt > 150) out.push({ x: a, y: b, w: c - a + 1, h: d - b + 1 });
  }
  return out;
}
// a tile = its face plus the rim and shade around it: 4 left and right, 3 above, 6 below (measured on the picture)
const M = { l: 4, r: 4, t: 3, b: 6 };
function cutTile(f) {
  const W = f.w + M.l + M.r, Ht = f.h + M.t + M.b, px = new Uint8Array(W * Ht * 4);
  for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) {
    const si = ((f.y - M.t + y) * bg.w + (f.x - M.l + x)) * 4, di = (y * W + x) * 4;
    px.set([bg.rgba[si], bg.rgba[si + 1], bg.rgba[si + 2], 255], di);
  }
  // the key's real silhouette: the game draws keys on the window colour (88, 94, 109), so the key is what hangs together with the face's middle
  // without crossing that colour. The window grey round the stepped corners and the next key's edge become transparent; the picture is then cut
  // to the key itself (dx, dy = how far the tile's top left moved).
  const isWindow = (i) => Math.abs(px[i] - 88) + Math.abs(px[i + 1] - 94) + Math.abs(px[i + 2] - 109) <= 24;
  const keep = new Uint8Array(W * Ht), stack = [];
  const seed = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < Ht && !keep[y * W + x] && !isWindow((y * W + x) * 4)) { keep[y * W + x] = 1; stack.push(x, y); } };
  seed(W >> 1, M.t + (f.h >> 1));
  while (stack.length) { const y = stack.pop(), x = stack.pop(); seed(x - 1, y); seed(x + 1, y); seed(x, y - 1); seed(x, y + 1); }
  let x0 = W, y0 = Ht, x1 = 0, y1 = 0;
  for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) if (keep[y * W + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, cut = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (keep[(y + y0) * W + x + x0]) cut.set(px.subarray(((y + y0) * W + x + x0) * 4, ((y + y0) * W + x + x0) * 4 + 4), (y * w + x) * 4);
  return { W: w, H: h, px: cut, dx: x0, dy: y0 };
}
function paste1x(t, L, colour, ox, oy) {                             // the label on the tile, layer by layer, at 1x
  const f = FILL[colour], over = (x, y, c, a) => { if (x < 0 || y < 0 || x >= t.W || y >= t.H || a <= 0) return; const i = (y * t.W + x) * 4; for (let k = 0; k < 3; k++) t.px[i + k] = Math.round(t.px[i + k] * (1 - a) + c[k] * a); t.px[i + 3] = 255; };
  for (const [layer, col] of [["shadow", [0, 0, 0]], ["grey", [187, 187, 187]], ["white", [255, 255, 255]], ["fill", f]]) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) over(ox + x, oy + y, col, Math.min(1, L[layer][y * L.w + x]));
}
function nearest(t, S) {                                              // whole-pixel enlargement only: every game pixel becomes an S x S block
  const w = t.W * S, h = t.H * S, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (Math.floor(y / S) * t.W + Math.floor(x / S)) * 4; out.set(t.px.subarray(i, i + 4), (y * w + x) * 4); }
  return { w, h, px: out };
}

// ---- go ----
const sprite = (sc) => readLabel(join(SRC, sc + ".png"));
const have = new Set(readdirSync(SRC).map((f) => Number(f.replace(".png", ""))));
const labelOf = {};                                                    // key name -> its label
for (const [sc, name] of Object.entries(KEYS)) if (have.has(Number(sc))) labelOf[name] = { sc: Number(sc), L: sprite(sc) };
labelOf.Esc = { sc: 1, L: joinLabels([sprite(18), sprite(31), sprite(46)]) };
for (const [name, d, sc] of [["Up", "up", 200], ["Down", "down", 208], ["Left", "left", 203], ["Right", "right", 205]]) labelOf[name] = { sc, L: arrowLabel(d) };
for (const [alias, of] of [["RShift", "Shift"], ["RAlt", "Alt"], ["RCtrl", "Ctrl"]]) labelOf[alias] = { ...labelOf[of], sc: labelOf[of].sc + 128 };

const faces = faceRects(), manifest = { note: "1x = the game's own pixels (tiles cut from UI/KeyBindings/backgrnd_keyboard.png, labels from KeyConfig/key). xN = every pixel enlarged to N x N blocks, nothing smoothed.", scales: SCALES, colours: ["red", "blue"], keys: [] };
// ---- bigger letters, a key as long as its label needs, and an outline that follows the key's own shape ----
const PAD = 2;                                                       // game pixels between the face's edge and the letters
const OUTLINE = [38, 42, 52];                                        // darker than the key's rim (88, 94, 109)
function scaleLabel(L, S) {
  const out = { w: L.w * S, h: L.h * S };
  for (const k of ["fill", "white", "grey", "shadow"]) { out[k] = new Float32Array(out.w * out.h); for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) out[k][y * out.w + x] = L[k][((y / S) | 0) * L.w + ((x / S) | 0)]; }
  return out;
}
/** One darker pixel all round the key's real shape (rounded corners, shadow band included), diagonals too so the ring has no gaps: the outline follows the key, not a box. */
function outline(t) {
  const W2 = t.W + 2, H2 = t.H + 2, px = new Uint8Array(W2 * H2 * 4), at = (x, y) => (x < 0 || y < 0 || x >= t.W || y >= t.H ? 0 : t.px[(y * t.W + x) * 4 + 3]);
  for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) px.set(t.px.subarray((y * t.W + x) * 4, (y * t.W + x) * 4 + 4), ((y + 1) * W2 + x + 1) * 4);
  for (let y = -1; y <= t.H; y++) for (let x = -1; x <= t.W; x++) if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) || at(x - 1, y - 1) || at(x + 1, y - 1) || at(x - 1, y + 1) || at(x + 1, y + 1))) px.set([...OUTLINE, 255], ((y + 1) * W2 + x + 1) * 4);
  return { W: W2, H: H2, px };
}

// ---- the labels as the game draws them: recovered from a screenshot of the keyboard window ----
// The screenshot is the window enlarged about 2.72 times with smoothing. Sampling it at the centre of each game pixel gives that pixel back, so every
// key's label is read at the game's own resolution, then snapped to a few fixed colours: sharp, no blur. Fill is recoloured red or blue afterwards.
const SHOT = join(HUB, "data/sprites/keycaps_source/keyboard-screenshot.png");
const SHADE_STEPS = [255, 241, 229, 217, 205, 187];
function shotFaces(im) {
  const n = im.w * im.h, seen = new Uint8Array(n), out = [], near = (i) => Math.abs(im.rgba[i * 4] - 248) + Math.abs(im.rgba[i * 4 + 1] - 249) + Math.abs(im.rgba[i * 4 + 2] - 250) <= 14;
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || !near(s0)) continue;
    const st = [s0]; seen[s0] = 1; let a = 1e9, b = 1e9, c = -1, d = -1, cnt = 0;
    while (st.length) { const p = st.pop(), x = p % im.w, y = (p / im.w) | 0; cnt++; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); for (const q of [p - 1, p + 1, p - im.w, p + im.w]) if (q >= 0 && q < n && !seen[q] && near(q) && Math.abs((q % im.w) - x) <= 1) { seen[q] = 1; st.push(q); } }
    if (cnt > 1500) out.push({ x: a, y: b, w: c - a + 1, h: d - b + 1 });
  }
  return out;
}
function rowsOf(fs2, gap) { const sorted = [...fs2].sort((p, q) => p.y - q.y), rows = []; for (const f of sorted) { const r = rows.find((q) => Math.abs(q[0].y - f.y) <= gap); r ? r.push(f) : rows.push([f]); } rows.forEach((r) => r.sort((p, q) => p.x - q.x)); return rows.sort((p, q) => p[0].y - q[0].y); }
function fit(pairs) { const n = pairs.length, mx = pairs.reduce((a, p) => a + p[0], 0) / n, my = pairs.reduce((a, p) => a + p[1], 0) / n; let sxy = 0, sxx = 0; for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; } const k = sxy / sxx; return [k, my - k * mx]; }
const bilin = (im, X, Y) => { const x0 = Math.floor(X), y0 = Math.floor(Y), tx = X - x0, ty = Y - y0, g = (x, y, c) => im.rgba[(Math.min(im.h - 1, Math.max(0, y)) * im.w + Math.min(im.w - 1, Math.max(0, x))) * 4 + c]; return [0, 1, 2].map((c) => g(x0, y0, c) * (1 - tx) * (1 - ty) + g(x0 + 1, y0, c) * tx * (1 - ty) + g(x0, y0 + 1, c) * (1 - tx) * ty + g(x0 + 1, y0 + 1, c) * tx * ty); };
/** name -> { w, h, kind: "red" | "blue", cells: [{ cls: "fill" | "white" | "shade", v }] } read from the screenshot, in face coordinates (0, 0 = the face's top left). */
function traceLabels(bgFaceRows) {
  if (!existsSync(SHOT)) return {};
  const im = decode(SHOT), sRows = rowsOf(shotFaces(im), 20).slice(-6), out = {}, xs = [], ys = [];
  if (sRows.length !== 6 || sRows.some((r, i) => r.length !== bgFaceRows[i].length)) return {};
  sRows.forEach((r, i) => r.forEach((f, j) => { const g = bgFaceRows[i][j]; xs.push([g.x + g.w / 2, f.x + f.w / 2]); ys.push([g.y + g.h / 2, f.y + f.h / 2]); }));
  const [kx, tx] = fit(xs), [ky, ty] = fit(ys);                       // game pixel -> screenshot pixel
  sRows.forEach((r, i) => r.forEach((f, j) => {
    const g = bgFaceRows[i][j], name = ROWS[i][1][j], rows2 = 13, cells = [], idx = (x, y) => y * g.w + x; let red = 0, blue = 0, fill = 0;
    for (let y = 0; y < rows2; y++) for (let x = 0; x < g.w; x++) {
      const [R, G, B] = bilin(im, kx * (g.x + x + 0.5) + tx - 0.5, ky * (g.y + y + 0.5) + ty - 0.5), d = Math.abs(R - 248) + Math.abs(G - 249) + Math.abs(B - 250), sat = Math.max(R, G, B) - Math.min(R, G, B);
      let c = null;
      if (sat > 70 && R > B) { const t = Math.min(1, (255 - G) / 221); c = t > 0.5 ? { cls: "fill", kind: "red" } : { cls: "white" }; if (t > 0.5) { fill++; red++; } }
      else if (sat > 70 && B > R) { const t = Math.min(1, (255 - R) / 255); c = t > 0.5 ? { cls: "fill", kind: "blue" } : { cls: "white" }; if (t > 0.5) { fill++; blue++; } }
      else if (d > 6) { const lum = (R + G + B) / 3, white = R > 252 && G > 252 && B > 252; c = white ? { cls: "white" } : { cls: "shade", v: SHADE_STEPS.reduce((a, b) => (Math.abs(b - lum) < Math.abs(a - lum) ? b : a)) }; }
      cells[idx(x, y)] = c;
    }
    if (fill >= 6) out[name] = { w: g.w, h: rows2, kind: red >= blue ? "red" : "blue", cells };
  }));
  return out;
}
/** The traced label on the tile, its fill in the colour asked for; every other pixel exactly as the game shows it. */
function pasteTraced(t, label, colour, ox, oy) {
  const f = FILL[colour];
  for (let y = 0; y < label.h; y++) for (let x = 0; x < label.w; x++) {
    const c = label.cells[y * label.w + x]; if (!c) continue; const X = ox + x, Y = oy + y; if (X < 0 || Y < 0 || X >= t.W || Y >= t.H) continue;
    const rgb = c.cls === "fill" ? f : c.cls === "white" ? [255, 255, 255] : [c.v, c.v, c.v + (c.v < 255 ? 1 : 0)];
    t.px.set([rgb[0], rgb[1], rgb[2], 255], (Y * t.W + X) * 4);
  }
}

const bgRows = ROWS.map(([y]) => faces.filter((f) => f.y === y).sort((p, q) => p.x - q.x)), traced = traceLabels(bgRows);
let done = 0, fromShot = 0;
for (const [y, names] of ROWS) {
  const row = faces.filter((f) => f.y === y).sort((a2, b2) => a2.x - b2.x);
  if (row.length !== names.length) throw new Error(`row ${y}: ${row.length} tiles, ${names.length} keys`);
  names.forEach((name, i) => {
    const lab = labelOf[name], tr = traced[name]; if (!lab && !tr) return;    // keys without a label of their own (Tab, Bksp, Lock, Enter, Psc, Brk, Slash, Win, Menu) stay in the window picture
    const f = row[i], narrow = f.w <= 30, tile = cutTile(f);
    // a label read from the screenshot sits exactly where the game puts it (in face coordinates); otherwise the game's label sprite, top left (or centred on a long key)
    let L = null, ox, oy;
    if (tr) { ox = M.l; oy = M.t; fromShot++; } else { L = scaleLabel(lab.L, 1); ox = M.l + (narrow ? PAD : Math.round((f.w - L.w) / 2)); oy = M.t + PAD; }
    ox -= tile.dx; oy -= tile.dy;
    for (const colour of ["red", "blue"]) {
      const t = { W: tile.W, H: tile.H, px: new Uint8Array(tile.px) }; if (tr) pasteTraced(t, tr, colour, ox, oy); else paste1x(t, L, colour, ox, oy);
      const o = outline(t);
      for (const S of SCALES) { const img = S === 1 ? { w: o.W, h: o.H, px: o.px } : nearest(o, S), dir = join(OUT, "x" + S, colour); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name + ".png"), encode(img.w, img.h, img.px)); }
    }
    manifest.keys.push({ name, scancode: lab?.sc ?? null, width: tile.W + 2, height: tile.H + 2, label: { x: ox + 1, y: oy + 1, w: tr ? tr.w : L.w, h: tr ? tr.h : L.h }, source: tr ? "screenshot" : "sprite" }); done++;
  });
}
manifest.note = "1x = the game's own pixels: tiles cut from UI/KeyBindings/backgrnd_keyboard.png, labels read from a screenshot of the keyboard window (data/sprites/keycaps_source) and snapped to a few colours, else the label sprites in KeyConfig/key. xN = every pixel enlarged to N x N blocks, nothing smoothed.";
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`keys: ${done} (${fromShot} from the screenshot), colours: 2, scales: ${SCALES.join(" ")} -> ${OUT}`);
