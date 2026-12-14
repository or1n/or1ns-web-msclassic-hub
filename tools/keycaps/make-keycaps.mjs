// Makes the game's keyboard keys ({key} in the Buff Watch alert) in red and blue at every scale.
//   node tools/keycaps/make-keycaps.mjs        -> data/sprites/keycaps/
// Method: every key is first made at its REAL size (1x = the game's own pixels): the tile is cut from the game's keyboard window
// picture (UI/KeyBindings/backgrnd_keyboard.png) and the label is the game's key label (KeyConfig/key/<scancode>.png) recoloured
// to the keyboard window's red or blue, enlarged 2 x 2 for bigger letters, the tile made as long as the letters need (nine-slice), and a darker
// one-pixel outline that follows the key's shape. Every other scale is made from that 1x picture by whole-pixel enlargement only (xN):
// hard pixel art, nothing smoothed.
// Node built-ins only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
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
const PANEL = [178, 186, 193];                                       // the window colour around the tiles (becomes transparent)
const BG = join(HUB, "data/sprites/ui/KeyBindings/backgrnd_keyboard.png");
// the keyboard window, row by row (top y of each row of keys, and the key on each tile from left to right)
const alpha = (a, b) => [...Array(b.charCodeAt(0) - a.charCodeAt(0) + 1)].map((_, i) => String.fromCharCode(a.charCodeAt(0) + i));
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
    const si = ((f.y - M.t + y) * bg.w + (f.x - M.l + x)) * 4, di = (y * W + x) * 4, p = bg.rgba.subarray(si, si + 3);
    if (p[0] === PANEL[0] && p[1] === PANEL[1] && p[2] === PANEL[2]) continue;   // outside the key: transparent
    px.set([p[0], p[1], p[2], 255], di);
  }
  return { W, H: Ht, px };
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
const LABEL_SCALE = 2;                                               // the label is the game's pixels enlarged 2 x 2 (whole pixels): bigger letters, still hard pixel art
const PAD = 2;                                                       // game pixels between the face's edge and the letters
const OUTLINE = [38, 42, 52];                                        // darker than the key's rim (88, 94, 109)
function scaleLabel(L, S) {
  const out = { w: L.w * S, h: L.h * S };
  for (const k of ["fill", "white", "grey", "shadow"]) { out[k] = new Float32Array(out.w * out.h); for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) out[k][y * out.w + x] = L[k][((y / S) | 0) * L.w + ((x / S) | 0)]; }
  return out;
}
/** A tile made wider: its two edges stay as they are, the flat face between them is repeated (nine-slice), so the pixel art is not stretched. */
function widen(tile, W2) {
  if (W2 <= tile.W) return tile;
  const px = new Uint8Array(W2 * tile.H * 4), mid = tile.W >> 1;
  for (let y = 0; y < tile.H; y++) for (let x = 0; x < W2; x++) {
    const sx = x < M.l + 2 ? x : x >= W2 - (M.r + 2) ? tile.W - (W2 - x) : mid;
    px.set(tile.px.subarray((y * tile.W + sx) * 4, (y * tile.W + sx) * 4 + 4), (y * W2 + x) * 4);
  }
  return { W: W2, H: tile.H, px };
}
/** One darker pixel all round the key's shape (the clipped corners stay round): the outline follows the sprite, not a box. */
function outline(t) {
  const W2 = t.W + 2, H2 = t.H + 2, px = new Uint8Array(W2 * H2 * 4), at = (x, y) => (x < 0 || y < 0 || x >= t.W || y >= t.H ? 0 : t.px[(y * t.W + x) * 4 + 3]);
  for (let y = 0; y < t.H; y++) for (let x = 0; x < t.W; x++) px.set(t.px.subarray((y * t.W + x) * 4, (y * t.W + x) * 4 + 4), ((y + 1) * W2 + x + 1) * 4);
  for (let y = -1; y <= t.H; y++) for (let x = -1; x <= t.W; x++) if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) px.set([...OUTLINE, 255], ((y + 1) * W2 + x + 1) * 4);
  return { W: W2, H: H2, px };
}

let done = 0;
for (const [y, names] of ROWS) {
  const row = faces.filter((f) => f.y === y).sort((a, b) => a.x - b.x);
  if (row.length !== names.length) throw new Error(`row ${y}: ${row.length} tiles, ${names.length} keys`);
  names.forEach((name, i) => {
    const lab = labelOf[name]; if (!lab) return;                       // keys without a label of their own (Tab, Bksp, Lock, Enter, Psc, Brk, Slash, Win, Menu) stay in the window picture
    const f = row[i], L = scaleLabel(lab.L, LABEL_SCALE), narrow = f.w <= 30;
    const tile = widen(cutTile(f), M.l + M.r + L.w + 2 * PAD);          // as long as its letters need (never shorter than the game's own key)
    const ox = M.l + (narrow ? PAD : Math.round((tile.W - M.l - M.r - L.w) / 2)), oy = M.t + PAD;   // one-wide keys: top left of the face; long keys: centred
    for (const colour of ["red", "blue"]) {
      const t = { W: tile.W, H: tile.H, px: new Uint8Array(tile.px) }; paste1x(t, L, colour, ox, oy);
      const o = outline(t);
      for (const S of SCALES) { const img = S === 1 ? { w: o.W, h: o.H, px: o.px } : nearest(o, S), dir = join(OUT, "x" + S, colour); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name + ".png"), encode(img.w, img.h, img.px)); }
    }
    manifest.keys.push({ name, scancode: lab.sc, width: tile.W + 2, height: tile.H + 2, label: { x: ox + 1, y: oy + 1, w: L.w, h: L.h } }); done++;
  });
}
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`keys: ${done}, colours: 2, scales: ${SCALES.join(" ")} -> ${OUT}`);
