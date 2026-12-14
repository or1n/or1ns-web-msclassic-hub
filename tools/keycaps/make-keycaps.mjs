// Makes the game's keyboard keys ({key} in the Buff Watch alert) in red and blue at every scale.
//   node tools/keycaps/make-keycaps.mjs        -> data/sprites/keycaps/
// Method: every key is first drawn at its REAL size (1x, native game pixels: 24 x 23 for a normal key), from the game's own
// key labels (data/sprites/ui/KeyBindings/KeyConfig/key/<scancode>.png) recoloured to the keyboard window's red and blue, on a key
// shape measured from a screenshot of the game's keyboard window. Every other scale is made from that 1x picture:
//   pixel/xN   whole-pixel enlargement (hard pixel art)
//   smooth/xN  the key shape stays hard pixel art, the label's edges are anti-aliased
// Node built-ins only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { inflateSync, deflateSync, crc32 } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const HUB = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(HUB, "data/sprites/ui/KeyBindings/KeyConfig/key/");
const OUT = join(HUB, "data/sprites/keycaps/");
const SCALES = [1, 2, 3, 4, 6, 8, 12, 16];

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

// ---- colours measured from the game's keyboard window ----
const RIM = [88, 94, 109], SHADE = [174, 182, 196], FACE = [248, 249, 250];
const FILL = { red: [255, 34, 34], blue: [0, 153, 221] };
const SPRITE_FILL = { red: [221, 85, 0], blue: [119, 204, 238] };   // the colours the label sprites are stored in
const H = 23;                                                        // key height in game pixels
const WIDTH = { Shift: 57, Ctrl: 35, Alt: 35, Space: 117 };         // everything else is one key wide
const UNIT = 24;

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

// ---- the key shape at 1x (game pixels), as RGBA ----
function keyShape(W) {
  const px = new Uint8Array(W * H * 4), set = (x, y, c) => px.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1, corner = (x === 0 || x === W - 1) && (y === 0 || y === H - 1);
    if (corner) continue;                                            // clipped corner: transparent
    if (edge) set(x, y, RIM);
    else if (x === 1 || x === W - 2 || y >= H - 4) set(x, y, SHADE);   // thin shade on both sides, thicker at the bottom
    else set(x, y, FACE);
  }
  return px;
}
function paste1x(px, W, L, colour, ox, oy) {
  const f = FILL[colour], over = (x, y, c, a) => { if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return; const i = (y * W + x) * 4; for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] * (1 - a) + c[k] * a); };
  for (const [layer, col] of [["shadow", [0, 0, 0]], ["grey", [187, 187, 187]], ["white", [255, 255, 255]], ["fill", f]]) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) over(ox + x, oy + y, col, Math.min(1, L[layer][y * L.w + x] * (layer === "shadow" ? 1 : 1)));
}

// ---- scaling ----
function nearest(px, W, S) { const w = W * S, h = H * S, out = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((Math.floor(y / S)) * W + Math.floor(x / S)) * 4; out.set(px.subarray(i, i + 4), (y * w + x) * 4); } return { w, h, px: out }; }
const bil = (m, w, h, fx, fy) => { const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : m[y * w + x]); return g(x0, y0) * (1 - tx) * (1 - ty) + g(x0 + 1, y0) * tx * (1 - ty) + g(x0, y0 + 1) * (1 - tx) * ty + g(x0 + 1, y0 + 1) * tx * ty; };
function smooth(shape, W, L, colour, ox, oy, S) {
  const base = nearest(shape, W, S), { w, h, px } = base, f = FILL[colour], k = Math.max(2, S / 1.5);
  const edge = (v) => Math.max(0, Math.min(1, (v - 0.5) * k + 0.5));      // a narrow band around the half-way line = an anti-aliased edge
  for (const [layer, col, soft] of [["shadow", [0, 0, 0], true], ["grey", [187, 187, 187], true], ["white", [255, 255, 255], false], ["fill", f, false]]) {
    const m = L[layer];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = (x + 0.5) / S - ox - 0.5, sy = (y + 0.5) / S - oy - 0.5; if (sx < -1 || sy < -1 || sx > L.w || sy > L.h) continue;
      const v = bil(m, L.w, L.h, sx, sy), a = soft ? Math.min(1, v) : edge(v); if (a <= 0) continue;
      const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * (1 - a) + col[c] * a);
    }
  }
  return base;
}

// ---- go ----
const have = new Set(readdirSync(SRC).map((f) => Number(f.replace(".png", ""))));
const sprite = (sc) => readLabel(join(SRC, sc + ".png"));
const keys = [];   // { name, W, label }
for (const [sc, name] of Object.entries(KEYS)) if (have.has(Number(sc))) keys.push({ name, sc: Number(sc), W: WIDTH[name] || UNIT, label: sprite(sc) });
keys.push({ name: "Esc", sc: 1, W: UNIT, label: joinLabels([sprite(18), sprite(31), sprite(46)]) });                 // E S C from their own sprites
for (const [name, d] of [["Up", "up"], ["Down", "down"], ["Left", "left"], ["Right", "right"]]) keys.push({ name, sc: { up: 200, down: 208, left: 203, right: 205 }[d], W: UNIT, label: arrowLabel(d) });

const manifest = { note: "1x = real game pixels. pixel/xN = hard pixel enlargement, smooth/xN = pixel-art key with anti-aliased label.", scales: SCALES, colours: ["red", "blue"], native: { keyHeight: H, keyWidth: UNIT, shape: { rim: RIM, shade: SHADE, face: FACE }, label: FILL }, keys: [] };
for (const colour of ["red", "blue"]) for (const k of keys) {
  const shape = keyShape(k.W), narrow = k.W <= UNIT + 1;
  const ox = narrow ? 4 : Math.round((k.W - k.label.w) / 2), oy = 3;      // one-wide keys: label at the top left; long keys: centred
  const native = new Uint8Array(shape); paste1x(native, k.W, k.label, colour, ox, oy);
  for (const S of SCALES) {
    const px = S === 1 ? { w: k.W, h: H, px: native } : (() => { const n = nearest(native, k.W, S); return n; })();
    for (const [style, img] of [["pixel", px], ...(S >= 3 ? [["smooth", smooth(shape, k.W, k.label, colour, ox, oy, S)]] : [])]) {
      const dir = join(OUT, style, "x" + S, colour); mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, k.name + ".png"), encode(img.w, img.h, img.px));
    }
  }
  if (colour === "red") manifest.keys.push({ name: k.name, scancode: k.sc, width: k.W, height: H, label: { x: ox, y: oy, w: k.label.w, h: k.label.h } });
}
writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`keys: ${keys.length}, colours: 2, scales: ${SCALES.join(" ")} -> ${OUT}`);
