// Map title reader (W4). Reads the two-line title in the game's minimap window (street name, map name) from a screen crop and
// hands candidates to map-name.mjs, which corrects them against game/maps.json. Pure: it takes pixels, returns text candidates.
//
// How it reads: the title is drawn in white (255,255,255) with a dark shadow, in the client's UI face. That face is not in the extract,
// so letters are NOT matched against a font. Each glyph is measured instead (does it reach the cap/ascender line, does it drop below
// the baseline, is it narrow or wide) and the shape sequence is matched against the real map names. A shape sequence is not a unique
// spelling, so a read is accepted only when exactly one map fits both lines (candidates.length === 1).

/** @typedef {{ width: number, height: number, data: Uint8ClampedArray | Uint8Array }} Img */

const TALL = new Set([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789bdfhkltij"]);
const DESC = new Set([..."gjpqyQ,;"]);
const NARROW = new Set([..."ijltf1I.,'!|r"]);
const WIDE = new Set([..."mwMW"]);

/** Shape class of one character: x (x-height), T (tall), D (drops), TD, with n / w for narrow / wide. */
export function shapeOf(ch) {
  if (ch === " ") return " ";
  const tall = TALL.has(ch), desc = DESC.has(ch);
  return (tall && desc ? "TD" : tall ? "T" : desc ? "D" : "x") + (WIDE.has(ch) ? "w" : NARROW.has(ch) ? "n" : "");
}
export const shapesOf = (text) => [...String(text)].map(shapeOf);

/** White text mask: all three channels at or above `min`. Shadow and background never pass. */
export function textMask(img, min = 235) {
  const m = new Uint8Array(img.width * img.height);
  for (let i = 0; i < m.length; i++) m[i] = img.data[i * 4] >= min && img.data[i * 4 + 1] >= min && img.data[i * 4 + 2] >= min ? 1 : 0;
  return m;
}

/** Runs of set flags; a run ends after `minGap` empty entries. */
function runs(flags, minGap) {
  const out = []; let s = -1, gap = 0;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i]) { if (s < 0) s = i; gap = 0; }
    else if (s >= 0 && ++gap >= minGap) { out.push([s, i - gap]); s = -1; gap = 0; }
  }
  if (s >= 0) out.push([s, flags.length - 1 - gap]);
  return out;
}

/** Text lines (row runs) and glyph boxes (column runs inside a line) of a mask. */
export function segment(mask, width, height) {
  const rowHas = new Array(height).fill(0);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (mask[y * width + x]) { rowHas[y] = 1; break; }
  const lines = [];
  for (const [t, b] of runs(rowHas, 3)) {
    const colHas = new Array(width).fill(0);
    for (let x = 0; x < width; x++) for (let y = t; y <= b; y++) if (mask[y * width + x]) { colHas[x] = 1; break; }
    const glyphs = runs(colHas, 1).map(([x0, x1]) => {
      let y0 = b, y1 = t;
      for (let y = t; y <= b; y++) for (let x = x0; x <= x1; x++) if (mask[y * width + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return { x0, x1, y0, y1 };
    });
    if (glyphs.length) lines.push({ top: t, bottom: b, glyphs });
  }
  return lines;
}

/** Glyph boxes of one line to shape classes (" " between words). Cap line = highest top, baseline = most common bottom. */
export function classify(line) {
  const g = line.glyphs; if (!g.length) return [];
  const mode = (a) => { const c = new Map(); for (const v of a) c.set(v, (c.get(v) || 0) + 1); return [...c].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0]; };
  const cap = Math.min(...g.map((q) => q.y0)), base = mode(g.map((q) => q.y1));
  const h = base - cap + 1, tol = Math.max(1, Math.round(h * 0.12));
  const widths = g.map((q) => q.x1 - q.x0 + 1), typical = widths.slice().sort((a, b) => a - b)[Math.floor(widths.length / 2)];
  const out = [];
  g.forEach((q, i) => {
    if (i > 0 && q.x0 - g[i - 1].x1 - 1 > Math.max(2, h * 0.35)) out.push(" ");
    const tall = q.y0 <= cap + tol, desc = q.y1 > base + tol, w = q.x1 - q.x0 + 1;
    out.push((tall && desc ? "TD" : tall ? "T" : desc ? "D" : "x") + (w <= typical * 0.55 ? "n" : w >= typical * 1.45 ? "w" : ""));
  });
  return out;
}

const stem = (s) => s.replace(/[nw]$/, "");
/** Edit distance of two class sequences; a width-suffix difference costs 0.3, a class difference 1. */
export function shapeDistance(a, b) {
  const cost = (p, q) => (p === q ? 0 : stem(p) === stem(q) ? 0.3 : 1);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost(a[i - 1], b[j - 1]));
    prev = cur;
  }
  return prev[b.length];
}

/** Maps whose `field` shape is within `slack` of the best (and the best within 30 % of the length: touching or split letters cost one edit). Best first. */
export function matchShape(shapes, maps, { slack = 0, field = "name" } = {}) {
  let best = Infinity; const scored = [];
  for (const m of maps) {
    const text = String(m[field] || ""); if (!text) continue;
    const d = shapeDistance(shapes, shapesOf(text)); scored.push({ m, d }); if (d < best) best = d;
  }
  if (best > Math.ceil(Math.max(1, shapes.length) * 0.3)) return [];
  return scored.filter((s) => s.d <= best + slack).map((s) => ({ id: s.m.id, name: s.m.name, street: s.m.street || "", distance: s.d }));
}

/**
 * Reads a title crop (street line on top, map name below).
 * @param {Img} img crop around the title text only
 * @param {{ id: number, name: string, street?: string }[]} maps rows of game/maps.json
 * @returns {{ lines: string[][], candidates: { id: number, name: string, street: string }[] }} exactly one candidate = a confident read
 */
export function readMapTitle(img, maps, minBright = 185) {
  const lines = segment(textMask(img, minBright), img.width, img.height).slice(0, 2).map(classify);
  if (!lines.length) return { lines, candidates: [] };
  const [streetLine, nameLine] = lines.length === 2 ? lines : [null, lines[0]];
  let candidates = matchShape(nameLine, maps, { field: "name" });
  if (streetLine && candidates.length > 1) {
    const ok = new Set(matchShape(streetLine, maps, { field: "street" }).map((m) => m.id));
    const both = candidates.filter((c) => ok.has(c.id));
    if (both.length) candidates = both;
  }
  return { lines, candidates };
}
