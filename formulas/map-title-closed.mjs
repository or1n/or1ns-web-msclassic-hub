// Closed minimap (Overlay spec D2): the map name as ONE line "Street : Map" in black text on a light bar at the window's top-left, with the
// [-] [+] [WORLD] buttons at the right end. Also the fallback for maps that have no minimap. Pure: pixels in, a read out; the same shape method as
// map-title-reader.mjs (cap line, descenders, narrow/wide), no font file needed. Which layout is on screen: findPanel() succeeds = open panel,
// else findClosedBar() = closed bar (see map-read.mjs readAnyMap).
import { segment, shapesOf, matchShape } from "./map-title-reader.mjs";

/** @typedef {{ width: number, height: number, data: Uint8ClampedArray | Uint8Array }} Img */
const isOrange = (r, g, b) => r > 200 && g > 120 && g < 195 && b < 100;

/** Orange blobs shaped like the WORLD button (about 4:1) in the top-left part, rightmost first. */
export function* worldTabs(img, maxFrac = 0.6) {
  const W = img.width, H = img.height, maxX = Math.floor(W * maxFrac), maxY = Math.min(H, Math.max(40, Math.floor(H * 0.12))), seen = new Uint8Array(maxX * maxY), d = img.data;
  for (let y = 0; y < maxY; y++) for (let x = maxX - 1; x >= 0; x--) {
    const k = y * maxX + x; if (seen[k]) continue; const i = (y * W + x) * 4; if (!isOrange(d[i], d[i + 1], d[i + 2])) continue;
    let x0 = x, x1 = x, y0 = y, y1 = y; const st = [k]; seen[k] = 1;
    while (st.length) { const c = st.pop(), cx = c % maxX, cy = (c / maxX) | 0; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= maxX || ny >= maxY) continue; const nk = ny * maxX + nx, j = (ny * W + nx) * 4; if (!seen[nk] && isOrange(d[j], d[j + 1], d[j + 2])) { seen[nk] = 1; st.push(nk); } } }
    const w = x1 - x0 + 1, h = y1 - y0 + 1; if (h >= 6 && w >= h * 2.6 && w <= h * 5.5) yield { x: x0, y: y0, w, h };
  }
}

/**
 * Which layout is on screen, per frame: the open panel has a PURE WHITE title field (255) next to the tab; the closed bar is light grey (222 to 244).
 * @returns {null | { layout: "open" | "closed", tab: { x: number, y: number, w: number, h: number }, box: { x: number, y: number, w: number, h: number } }}
 *   box: the closed bar's text area, or for the open panel the header field row
 */
export function findTitleLayout(img, maxFrac = 0.6) {
  const W = img.width, H = img.height, d = img.data;
  for (const o of worldTabs(img, maxFrac)) {
    const tx = Math.max(0, Math.round(o.h * 0.45)), tw = o.x - Math.round(o.w * 0.9) - 4 - tx, ty = Math.max(0, o.y - Math.round(o.h * 0.3)), th = Math.min(H - ty, Math.round(o.h * 1.6));
    if (tw < o.h * 4) continue;
    let neutral = 0, n = 0, white = 0, bright = 0;
    for (let yy = ty; yy < ty + th; yy++) for (let xx = tx; xx < tx + tw; xx++) { const i = (yy * W + xx) * 4, r = d[i], g = d[i + 1], b = d[i + 2]; n++; if (Math.abs(r - g) < 22 && Math.abs(g - b) < 32) { neutral++; if (r > 200) { bright++; if (r >= 250 && g >= 250 && b >= 248) white++; } } }
    if (neutral / n < 0.95 || !bright) continue;
    return { layout: white / bright > 0.5 ? "open" : "closed", tab: o, box: { x: tx, y: ty, w: tw, h: th } };
  }
  return null;
}

/** The closed title bar (see findTitleLayout): { x, y, w, h } of the text area and the button, or null (open panel, or none). */
export function findClosedBar(img, maxFrac = 0.6) {
  const l = findTitleLayout(img, maxFrac); return l && l.layout === "closed" ? { ...l.box, orange: l.tab } : null;
}

/** Dark text mask on the light bar. */
function darkMask(img, box, max = 125) {
  const m = new Uint8Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) { const i = ((box.y + y) * img.width + box.x + x) * 4; m[y * box.w + x] = img.data[i] < max && img.data[i + 1] < max && img.data[i + 2] < max ? 1 : 0; }
  return m;
}

const modeOf = (a) => { const c = new Map(); for (const v of a) c.set(v, (c.get(v) || 0) + 1); return [...c].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0]; };

/** Glyph boxes of one line to words, the colon word found by its geometry: a lone narrow mark that starts below the cap line. */
export function splitWords(glyphs) {
  const cap = Math.min(...glyphs.map((q) => q.y0)), base = modeOf(glyphs.map((q) => q.y1)), h = base - cap + 1, gap = Math.max(2, h * 0.35);
  const words = []; let cur = [];
  glyphs.forEach((q, i) => { if (i && q.x0 - glyphs[i - 1].x1 - 1 > gap) { words.push(cur); cur = []; } cur.push(q); }); if (cur.length) words.push(cur);
  const colon = words.findIndex((w) => w.length === 1 && w[0].y0 > cap + h * 0.2 && w[0].x1 - w[0].x0 + 1 <= h * 0.4);
  return { words, colon, cap, base, h };
}

/** Shape tokens of some words with the line's own cap line and baseline (width classes as in map-title-reader classify). */
function tokens(words, cap, base, h) {
  const all = words.flat(), tol = Math.max(1, Math.round(h * 0.12)), ws = all.map((q) => q.x1 - q.x0 + 1).sort((a, b) => a - b), typical = ws[Math.floor(ws.length / 2)] || 1, out = [];
  words.forEach((w, wi) => { if (wi) out.push(" "); for (const q of w) { const tall = q.y0 <= cap + tol, desc = q.y1 > base + tol, wd = q.x1 - q.x0 + 1; out.push((tall && desc ? "TD" : tall ? "T" : desc ? "D" : "x") + (wd <= typical * 0.55 ? "n" : wd >= typical * 1.45 ? "w" : "")); } });
  return out;
}

/** Lookup built once from game/maps.json: the distinct streets and the maps of each street. */
export function prepareClosedIndex(maps) {
  const by = new Map(); for (const m of maps) { const s = m.street || ""; if (!by.has(s)) by.set(s, []); by.get(s).push(m); }
  return { by, streets: [...by.keys()].filter(Boolean).map((name, id) => ({ id, name })) };
}

/**
 * @param {Img} img whole window picture
 * @param {ReturnType<typeof prepareClosedIndex>} index
 * @param {{ bar?: ReturnType<typeof findClosedBar>, maxFrac?: number }} [opt] a bar found earlier
 * @returns {{ bar: ReturnType<typeof findClosedBar>, read: null | { id: number, name: string, street: string, confidence: number, via: string }, text: string[] }}
 */
export function readClosedTitle(img, index, opt = {}) {
  const bar = opt.bar || findClosedBar(img, opt.maxFrac); if (!bar) return { bar: null, read: null, text: [] };
  const lines = segment(darkMask(img, bar), bar.w, bar.h).sort((a, b) => b.glyphs.length - a.glyphs.length), line = lines[0];
  if (!line || line.glyphs.length < 4) return { bar, read: null, text: [] };
  const { words, colon, cap, base, h } = splitWords(line.glyphs); if (colon < 1 || colon >= words.length - 1) return { bar, read: null, text: [] };
  const st = tokens(words.slice(0, colon), cap, base, h), nm = tokens(words.slice(colon + 1), cap, base, h);
  const streets = matchShape(st, index.streets, { field: "name" }); if (!streets.length) return { bar, read: null, text: [] };
  const pool = streets.flatMap((s) => index.by.get(s.name) || []);
  const names = matchShape(nm, pool, { field: "name" });
  const text = [streets.map((s) => s.name).join("|"), names.map((n) => n.name).join("|")];
  if (names.length !== 1) return { bar, read: null, text };
  const n = names[0], conf = Math.max(0.5, 0.95 - 0.15 * n.distance - 0.05 * (streets.length - 1));
  return { bar, read: { id: n.id, name: n.name, street: n.street, confidence: conf, via: "closed" }, text };
}

export { shapesOf };
