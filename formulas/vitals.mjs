// Reads the HP, MP and EXP of the game's status bar from a picture of the game window at the game's own size (width about 1366).
// Pure: no DOM, no files. The numbers are drawn with the game's bitmap fonts (white digits with a soft shadow), so they are recognised by the
// fonts themselves (data/game/vitals-fonts.json, made by tools/vitals/build-fonts.mjs): every glyph is compared with the white pixels of the picture,
// glyph by glyph, along a line of text. Nothing here guesses a position: a line is found where digits in the game's font stand next to each other.
//
//   const fonts = prepareFonts(json);                       // once
//   const f = scanFrame(rgba, w, h, fonts);                 // finds the lines and reads them: { vitals, lines, W }
//   const v = readVitals(W, w, h, f.boxes, fonts);          // then each new picture only re-reads the boxes it found

/** Prepares the glyph masks. @param {{ fonts: Record<string, { height: number, glyphs: { ch: string, w: number, h: number, ox?: number, oy?: number, rows: string[], sprite?: string }[] }> }} json */
export function prepareFonts(json) {
  return Object.entries(json.fonts).map(([name, f]) => {
    const glyphs = f.glyphs.map((g) => {
      const ink = new Uint8Array(g.w * g.h); let n = 0;
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.rows[y][x] === "1") { ink[y * g.w + x] = 1; n++; }
      // the same shape as a scaled picture shows it: smeared by a pixel, then taken off its mean and scaled to length 1 (for the correlation reading)
      const sm = new Float32Array(g.w * g.h); for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { let a = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < g.w && yy < g.h) a += ink[yy * g.w + xx] * (i && j ? 1 : i || j ? 2 : 4); } sm[y * g.w + x] = a / 16; }
      let mean = 0; for (const v of sm) mean += v; mean /= sm.length; const tz = new Float32Array(sm.length); let nn = 0; for (let k = 0; k < sm.length; k++) { tz[k] = sm[k] - mean; nn += tz[k] * tz[k]; } const kk = nn > 0 ? 1 / Math.sqrt(nn) : 0; for (let k = 0; k < tz.length; k++) tz[k] *= kk;
      return { ch: g.ch, w: g.w, h: g.h, ox: g.ox || 0, oy: g.oy || 0, ink, n, tz, sprite: g.sprite };
    });
    return { name, height: f.height, glyphs, digits: glyphs.filter((g) => /\d/.test(g.ch)), byCh: new Map(glyphs.map((g) => [g.ch, g])) };
  });
}

/** How white each pixel is, 0..1 (the digits are white): from the smallest of r, g, b, so a coloured gauge is not white. */
export function whiteness(rgba, w, h, lo = 170, hi = 240) {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const m = Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); out[i] = m <= lo ? 0 : m >= hi ? 1 : (m - lo) / (hi - lo); }
  return out;
}

/** Overlap of the white pixels with a glyph's ink inside the glyph's cell: 1 = the same shape, 0 = nothing in common. */
function cell(W, ww, hh, g, x, y) {
  const gx = x + g.ox, gy = y + g.oy; let inter = 0, uni = 0;
  for (let j = 0; j < g.h; j++) {
    const py = gy + j; for (let i = 0; i < g.w; i++) {
      const px = gx + i, ink = g.ink[j * g.w + i], v = px < 0 || py < 0 || px >= ww || py >= hh ? 0 : W[py * ww + px];
      inter += v < ink ? v : ink; uni += v > ink ? v : ink;
    }
  }
  return uni > 0 ? inter / uni : 0;
}

/** Correlation of a glyph's smeared shape with the picture's brightness in its cell (the picture is the smallest of r, g, b, 0..1): 1 = the same pattern, and the ink has to be clearly brighter than the rest. */
function cellNCC(V, ww, hh, g, x, y) {
  const gx = x + g.ox, gy = y + g.oy; if (gx < 0 || gy < 0 || gx + g.w > ww || gy + g.h > hh) return 0;
  let m = 0, ink = 0, ni = 0, out = 0, no = 0; const n = g.w * g.h;
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { const v = V[(gy + j) * ww + gx + i]; m += v; if (g.ink[j * g.w + i]) { ink += v; ni++; } else { out += v; no++; } }
  if (!ni || !no || ink / ni - out / no < 0.18) return 0;                            // no white-on-dark contrast here: not text
  m /= n; let dot = 0, vv = 0; for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { const d = V[(gy + j) * ww + gx + i] - m; dot += d * g.tz[j * g.w + i]; vv += d * d; }
  return vv > 0 ? Math.max(0, dot / Math.sqrt(vv)) : 0;
}

/** The glyph of a font that fits best with its cell at (x, y), trying a pixel of play each way (a picture scaled down moves a glyph by a pixel). */
function bestGlyph(W, ww, hh, font, x, y, play = 1, set = font.glyphs, P = STRICT) {
  let best = { g: null, s: 0, x, y }; const score = P.ncc ? cellNCC : cell;
  for (const g of set) for (let dy = -play; dy <= play; dy++) for (let dx = -play; dx <= play; dx++) { const s = score(W, ww, hh, g, x + dx, y + dy); if (s > best.s) best = { g, s, x: x + dx, y: y + dy }; }
  return best;
}

/** How sure a glyph has to be. Strict for a clean picture; loose for one that was scaled (the strokes are blurred and sit between pixels). */
/** @typedef {{ ncc?: boolean, seed: number, seedPlay: number, glyph: number, lo: number, hi: number }} Pass */
/** @type {Pass} */
export const STRICT = { seed: 0.78, seedPlay: 0, glyph: 0.6, lo: 170, hi: 240 };
/** @type {Pass} */
export const LOOSE = { ncc: true, seed: 0.72, seedPlay: 0, glyph: 0.62, lo: 0, hi: 255 };

/** Follows a line of text to the right from a cell at (x, y) (the first glyph is given), until no glyph fits. */
function chainRight(W, ww, hh, font, first, y, P = STRICT) {
  const chars = [first]; let x = first.x + first.g.w, miss = 0;
  for (let guard = 0; guard < 40; guard++) {
    const b = bestGlyph(W, ww, hh, font, x, y, 1, font.glyphs, P);
    if (b.g && b.s >= P.glyph) { chars.push(b); x = b.x + b.g.w; miss = 0; } else { if (++miss > 0) break; }
  }
  return chars;
}
/** And to the left of the first glyph: glyph cells that end where the line starts. */
function extendLeft(W, ww, hh, font, chars, y, P = STRICT) {
  for (let guard = 0; guard < 6; guard++) {
    const x1 = chars[0].x; let found = null;
    for (const g of font.glyphs) { const b = bestGlyph(W, ww, hh, font, x1 - g.w, y, 1, [g], P); if (b.s >= P.glyph + 0.05 && (!found || b.s > found.s)) found = b; }
    if (!found) break; chars.unshift(found);
  }
  return chars;
}

/** Reads the text of a line whose box is known: { text, score, x, y, w }, or null when nothing in the box fits a glyph of the font. */
export function readBox(W, ww, hh, box, font, P = STRICT) {
  let best = null;
  for (let y = box.y - 1; y <= box.y + 1; y++) {
    // the first glyph: scan the box from the left for a cell that fits
    for (let x = box.x - 1; x <= box.x + Math.min(box.w, 14); x++) {
      const b = bestGlyph(W, ww, hh, font, x, y, 0, font.glyphs, P);
      if (b.g && b.s >= P.glyph + 0.1) {
        const chars = chainRight(W, ww, hh, font, b, y, P), score = chars.reduce((a, c) => a + c.s, 0) / chars.length;
        if (!best || chars.length > best.chars.length || (chars.length === best.chars.length && score > best.score)) best = { chars, score, y };
        break;
      }
    }
  }
  if (!best) return null;
  const c = best.chars; return { text: c.map((q) => q.g.ch).join(""), score: best.score, x: c[0].x, y: best.y, w: c[c.length - 1].x + c[c.length - 1].g.w - c[0].x };
}

/** Finds the lines of text the fonts draw in a region of the picture: digits are found first (the most recognisable glyphs), then each line is followed both ways. */
export function findLines(W, ww, hh, fonts, region = { x: 0, y: 0, w: ww, h: hh }, P = STRICT) {
  const lines = [], r = { x: Math.max(0, region.x), y: Math.max(0, region.y), w: Math.min(ww, region.x + region.w) - Math.max(0, region.x), h: Math.min(hh, region.y + region.h) - Math.max(0, region.y) };
  // integral image of the whiteness, to skip cells that hold no text at all
  const I = new Float32Array((ww + 1) * (hh + 1));
  for (let y = 0; y < hh; y++) { let row = 0; for (let x = 0; x < ww; x++) { row += W[y * ww + x]; I[(y + 1) * (ww + 1) + x + 1] = I[y * (ww + 1) + x + 1] + row; } }
  const sum = (x, y, w, h) => I[(y + h) * (ww + 1) + x + w] - I[y * (ww + 1) + x + w] - I[(y + h) * (ww + 1) + x] + I[y * (ww + 1) + x];
  for (const font of fonts) {
    const fh = font.height, cw = 7, taken = new Uint8Array(ww * hh), seeds = [];
    for (let y = r.y; y + fh <= r.y + r.h; y++) for (let x = r.x; x + cw <= r.x + r.w; x++) {
      if (!P.ncc) { const s = sum(x, y, cw, fh); if (s < 6 || s > cw * fh * 0.55) continue; }
      const b = bestGlyph(W, ww, hh, font, x, y, P.seedPlay, font.digits, P); if (b.g && b.s >= P.seed) seeds.push({ ...b, key: b.s });
    }
    seeds.sort((a, b) => b.s - a.s);
    const used = [];
    for (const sd of seeds) {                                           // one seed per glyph place
      let clash = false; for (let j = 0; j < sd.g.h && !clash; j++) for (let i = 0; i < sd.g.w; i++) if (taken[(sd.y + j) * ww + sd.x + i]) { clash = true; break; }
      if (clash) continue; for (let j = 0; j < sd.g.h; j++) for (let i = 0; i < sd.g.w; i++) taken[(sd.y + j) * ww + sd.x + i] = 1; used.push(sd);
    }
    used.sort((a, b) => a.y - b.y || a.x - b.x);
    const done = new Set();
    for (const sd of used) {
      if (done.has(sd)) continue;
      const y = sd.y; let chars = chainRight(W, ww, hh, font, sd, y, P); chars = extendLeft(W, ww, hh, font, chars, y, P);
      for (const o of used) if (o.y === y || Math.abs(o.y - y) <= 1) if (chars.some((c) => c.x === o.x)) done.add(o);
      if (chars.length < 3 && !chars.every((c) => /\d/.test(c.g.ch))) continue;   // a new level shows a one or two digit EXP
      const text = chars.map((c) => c.g.ch).join(""), score = chars.reduce((a, c) => a + c.s, 0) / chars.length, x0 = chars[0].x, last = chars[chars.length - 1];
      lines.push({ font: font.name, text, score, box: { x: x0, y, w: last.x + last.g.w - x0, h: font.height }, chars: chars.map((c) => ({ ch: c.g.ch, x: c.x, y: c.y, s: c.s })) });
    }
  }
  return lines;
}

const num = (s) => Number(String(s).replace(/,/g, ""));
const HP_MP = /^\[?(\d[\d,]*)\/(\d[\d,]*)\]?$/, EXP = /^(\d[\d,]*)\[(\d+(?:\.\d+)?)%?\]?$/, EXP_NUM = /^(?:\d{1,3}(?:,\d{3})+|\d{1,10})$/, EXP_PCT = /^\[?(\d{1,3}\.\d{1,2})%?\]?$/;

/** Turns found lines into the vitals. colourAt(x, y) -> [r, g, b] tells the red HP gauge from the blue MP gauge when the two lines are not told apart by place. */
export function parseVitals(lines, colourAt = null) {
  const pairs = [], out = { hp: null, mp: null, exp: null };
  for (const l of lines) {
    const hm = HP_MP.exec(l.text), em = EXP.exec(l.text);
    if (hm && num(hm[1]) <= num(hm[2]) && num(hm[2]) > 0) pairs.push({ cur: num(hm[1]), max: num(hm[2]), box: l.box, font: l.font, score: l.score, text: l.text });
    else if (em && (!out.exp || l.score > out.exp.score)) out.exp = { cur: num(em[1]), pct: Number(em[2]), box: l.box, font: l.font, score: l.score, text: l.text };
  }
  // the number and the green [percent] are drawn in two colours, so they can come as two lines on one row: put them together
  if (!out.exp) {
    const nums = lines.filter((l) => EXP_NUM.test(l.text)), pcts = lines.filter((l) => EXP_PCT.test(l.text) && Number(EXP_PCT.exec(l.text)[1]) <= 100).sort((x, y) => y.score - x.score);
    for (const p of pcts) {
      // the number that ends nearest before the percent (a short one must be close: a stray digit elsewhere is not the EXP)
      const end = (n) => n.box.x + n.box.w, near = nums.filter((n) => Math.abs(p.box.y - n.box.y) <= 3 && p.box.x >= end(n) - 2 && p.box.x - end(n) < (n.text.length < 3 ? 12 : 40));
      const last = Math.max(...near.map(end)), n = near.filter((q) => last - end(q) <= 2).sort((x, y) => y.text.length - x.text.length || y.score - x.score)[0];
      if (n) { out.exp = { cur: num(n.text), pct: Number(EXP_PCT.exec(p.text)[1]), box: { x: n.box.x, y: n.box.y, w: p.box.x + p.box.w - n.box.x, h: n.box.h }, font: n.font, score: Math.min(n.score, p.score), text: n.text + "[" + p.text.replace(/[\[\]%]/g, "") + "%]" }; break; }
    }
  }
  // two fonts can read the same line (the 800 x 600 box font looks like the wide one): one line, once
  const overlap = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? (w * h) / (Math.min(a.w, b.w) * Math.min(a.h, b.h)) : 0; };
  pairs.sort((a, b) => b.score - a.score || (a.font === "mainbar-gauge" ? -1 : 1));
  const uniq = []; for (const p of pairs) if (!uniq.some((q) => overlap(q.box, p.box) > 0.5)) uniq.push(p);
  const two = uniq.slice(0, 2);
  if (two.length === 2) {
    const [a, b] = two, sameRow = Math.abs(a.box.y - b.box.y) <= 3, first = sameRow ? (a.box.x <= b.box.x ? [a, b] : [b, a]) : (a.box.y <= b.box.y ? [a, b] : [b, a]);
    let [hp, mp] = first;
    if (colourAt) {                                                       // the gauge's colour beats the place: red is HP, blue is MP
      const tone = (p) => { const c = colourAt(p.box.x + Math.floor(p.box.w / 2), p.box.y + p.box.h + 1); return c ? c[0] - c[2] : 0; };
      if (tone(hp) < -25 && tone(mp) > 25) [hp, mp] = [mp, hp];
    }
    out.hp = hp; out.mp = mp;
  } else if (two.length === 1) out.hp = two[0];
  return out;
}

/** Finds and reads everything in one go: the bottom part of the picture is searched (the status bar is there). */
export function scanFrame(rgba, w, h, fonts, opts = {}) {
  const region = opts.region || { x: 0, y: Math.floor(h * 0.6), w, h: h - Math.floor(h * 0.6) };
  const colourAt = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? [rgba[(y * w + x) * 4], rgba[(y * w + x) * 4 + 1], rgba[(y * w + x) * 4 + 2]] : null);
  const vitals = { hp: null, mp: null, exp: null }, how = {}, lines = []; let W = null, loose = false;
  // a clean picture is read the strict way; whatever it did not give (a scaled picture has blurred strokes) is read again the loose way
  for (const [name, P] of /** @type {Array<[string, Pass]>} */ ([["strict", STRICT], ["loose", LOOSE]])) {
    if (vitals.hp && vitals.mp && vitals.exp) break;
    const Wp = whiteness(rgba, w, h, P.lo, P.hi), ls = findLines(Wp, w, h, fonts, region, P), v = parseVitals(ls, colourAt); lines.push(...ls);
    for (const k of ["hp", "mp", "exp"]) if (!vitals[k] && v[k]) { vitals[k] = v[k]; how[k] = name; }
    if (!W || name === "loose") W = Wp; if (name === "loose" && Object.values(how).includes("loose")) loose = true;
  }
  const P = loose ? LOOSE : STRICT, box = (k) => vitals[k] && { box: vitals[k].box, font: vitals[k].font, tolerance: how[k] };
  return { W, lines, vitals, tolerance: loose ? "loose" : "strict", levels: P, boxes: { hp: box("hp"), mp: box("mp"), exp: box("exp") } };
}

/** Each new picture: read only the places found before. A box that stops giving a reading of the same shape is reported as lost (null), so the caller can scan again. */
export function readVitals(W, w, h, boxes, fonts, P = STRICT) {
  const out = { hp: null, mp: null, exp: null };
  for (const k of ["hp", "mp", "exp"]) {
    const b = boxes[k]; if (!b) continue; const font = fonts.find((f) => f.name === b.font); if (!font) continue;
    const r = readBox(W, w, h, { x: b.box.x, y: b.box.y, w: b.box.w + 4, h: b.box.h }, font, b.tolerance === "loose" ? LOOSE : P); if (!r) continue;
    const parsed = parseVitals([{ text: r.text, box: { x: r.x, y: r.y, w: r.w, h: font.height }, font: font.name, score: r.score }]);
    if (k === "exp" && parsed.exp) out.exp = parsed.exp; else if (k !== "exp" && (parsed.hp || parsed.mp)) out[k] = parsed.hp || parsed.mp;
  }
  return out;
}
