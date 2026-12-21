// Minimap panel finder and picture matcher (M11). Pure: pixels in, geometry / ids out. Rules: UI-RULES 4, 5, 11.
// The panel is found, never assumed at fixed pixels: the orange WORLD tab (about 34 x 9 game pixels) gives the scale and the right edge,
// the white title field to its left gives the left edge. Everything else is laid out in game pixels (1x) times that scale.
// The minimap picture is drawn at the map sprite's own size, so the picture is compared with the extract's map sprites by a small
// luminance grid (aspect filter, then normalised correlation). Uncertain results are null, never a guess.

/** @typedef {{ width: number, height: number, data: Uint8ClampedArray | Uint8Array }} Img */

export const TAB_W = 34, TAB_H = 9;           // the WORLD tab in game pixels
export const GRID_W = 24, GRID_H = 16;        // luminance grid of a picture or sprite

const isOrange = (d, o) => d[o] > 200 && d[o + 1] > 130 && d[o + 1] < 190 && d[o + 2] < 70;
const isWhite = (d, o) => d[o] > 235 && d[o + 1] > 235 && d[o + 2] > 235;

/**
 * Finds the minimap panel. Searches the top-left `searchW` x `searchH` of the frame (default: the left half, top 60 %).
 * @returns {{ x: number, y: number, right: number, scale: number, tab: { x: number, y: number, w: number, h: number } } | null}
 *   x, y = panel top-left in frame pixels; scale = frame pixels per game pixel.
 */
export function findPanel(img, { searchW = Math.floor(img.width * 0.5), searchH = Math.floor(img.height * 0.6) } = {}) {
  const W = img.width, d = img.data, sw = Math.min(W, searchW), sh = Math.min(img.height, searchH);
  // orange pixels, per connected blob (row runs merged by overlap): keep blobs whose shape is the tab (about 34 : 9)
  const seen = new Uint8Array(sw * sh); let best = null;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    if (seen[y * sw + x] || !isOrange(d, (y * W + x) * 4)) continue;
    let x0 = x, x1 = x, y0 = y, y1 = y, n = 0; const st = [[x, y]]; seen[y * sw + x] = 1;
    while (st.length) {
      const [cx, cy] = st.pop(); n++;
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (nx < 0 || ny < 0 || nx >= sw || ny >= sh || seen[ny * sw + nx] || !isOrange(d, (ny * W + nx) * 4)) continue;
        seen[ny * sw + nx] = 1; st.push([nx, ny]);
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, ratio = w / h;
    if (w < 12 || ratio < 2.6 || ratio > 4.8 || n < w * h * 0.35) continue;   // the lettering leaves holes: at least 35 % filled
    if (!best || n > best.n) best = { x: x0, y: y0, w, h, n };
  }
  if (!best) return null;
  const scale = best.w / TAB_W;
  // left edge: the white title field to the left of the tab (merge the lettering gaps), on the tab's centre row
  const row = best.y + Math.floor(best.h / 2), gap = Math.round(7 * scale); let fieldLeft = -1, last = -1;
  for (let x = best.x - 1; x >= 0; x--) {
    if (isWhite(d, (row * W + x) * 4)) { fieldLeft = x; last = x; } else if (fieldLeft >= 0 && last - x > gap * 3) break;
  }
  if (fieldLeft < 0) return null;
  const x = Math.max(0, Math.round(fieldLeft - 1.5 * scale)), y = Math.max(0, Math.round(best.y - 8 * scale));
  return { x, y, right: Math.round(best.x + best.w + 6.5 * scale), scale, tab: { x: best.x, y: best.y, w: best.w, h: best.h } };
}

/** Copy of a region, resampled (nearest) by `f` frame pixels per output pixel^-1: out size = round(w * f). */
export function crop(img, x, y, w, h, f = 1) {
  x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
  w = Math.min(img.width - x, Math.round(w)); h = Math.min(img.height - y, Math.round(h));
  const ow = Math.max(1, Math.round(w * f)), oh = Math.max(1, Math.round(h * f)), data = new Uint8ClampedArray(ow * oh * 4);
  for (let j = 0; j < oh; j++) for (let i = 0; i < ow; i++) {
    const sx = x + Math.min(w - 1, Math.floor(i / f)), sy = y + Math.min(h - 1, Math.floor(j / f)), s = (sy * img.width + sx) * 4, o = (j * ow + i) * 4;
    data[o] = img.data[s]; data[o + 1] = img.data[s + 1]; data[o + 2] = img.data[s + 2]; data[o + 3] = 255;
  }
  return { width: ow, height: oh, data };
}

/** The two-line title (area, map) as an image normalised to 2 pixels per game pixel, which is what map-title-reader.mjs measures. */
export function titleCrop(img, panel) {
  const u = panel.scale;
  return crop(img, panel.x + 50 * u, panel.y + 26 * u, panel.right - panel.x - 52 * u, 31 * u, 2 / u);
}

/** The minimap picture: the dark rectangle below the title. Returns { x, y, w, h } in frame pixels, or null. */
export function pictureBox(img, panel) {
  return layoutBox(img, panel) || darkBox(img, panel);
}

/**
 * The picture box from the panel layout: top 72 game pixels below the panel top, bottom where the uniform frame colour of the left margin
 * ends (the panel is 13 game pixels taller than the picture), left and right where the picture differs from that frame colour.
 * Works for bright map pictures, which the dark-rectangle search below cannot see.
 */
function layoutBox(img, panel) {
  const u = panel.scale, W = img.width, H = img.height, d = img.data;
  const y = Math.round(panel.y + 72 * u), sx = Math.round(panel.x + 2.5 * u), x0 = Math.round(panel.x + 3 * u), x1 = Math.min(W - 1, panel.right - Math.round(3 * u));
  if (sx < 0 || x1 - x0 < 8 * u || y + 8 * u >= H) return null;
  const r = d[(y * W + sx) * 4], g = d[(y * W + sx) * 4 + 1], b = d[(y * W + sx) * 4 + 2];
  const frameAt = (x, yy) => { const o = (yy * W + x) * 4; return Math.abs(d[o] - r) + Math.abs(d[o + 1] - g) + Math.abs(d[o + 2] - b) < 24; };
  let yb = y; while (yb + 1 < H && yb < y + 500 * u && frameAt(sx, yb + 1)) yb++;
  const h = Math.round(yb - y + 1 - 13 * u); if (h < 8 * u) return null;
  let xl = -1, xr = -1;
  for (let x = x0; x <= x1; x++) { let hit = false; for (let yy = y; yy < y + h && !hit; yy += 2) if (!frameAt(x, yy)) hit = true; if (hit) { if (xl < 0) xl = x; xr = x; } }
  return xl >= 0 && xr - xl >= 8 * u ? { x: xl, y, w: xr - xl + 1, h } : null;
}

function darkBox(img, panel) {
  const u = panel.scale, W = img.width, d = img.data, top = Math.round(panel.y + 66 * u), x0 = Math.round(panel.x + 3 * u), x1 = Math.min(W - 1, panel.right - Math.round(3 * u));
  const bottom = Math.min(img.height - 1, Math.round(panel.y + 66 * u + 400 * u));
  const dark = (o) => d[o] + d[o + 1] + d[o + 2] < 330, wide = x1 - x0 + 1; if (wide < 8) return null;
  const rowDark = (y) => { let n = 0; for (let x = x0; x <= x1; x += 2) if (dark((y * W + x) * 4)) n++; return n / (wide / 2); };
  let yt = -1, yb = -1;
  for (let y = top; y <= bottom; y++) { if (rowDark(y) > 0.5) { if (yt < 0) yt = y; yb = y; } else if (yt >= 0 && y - yb > 2 * u) break; }
  if (yt < 0 || yb - yt < 8 * u) return null;
  let xl = -1, xr = -1;
  for (let x = x0; x <= x1; x++) { let n = 0, t = 0; for (let y = yt; y <= yb; y += 2) { t++; if (dark((y * W + x) * 4)) n++; } if (n / t > 0.5) { if (xl < 0) xl = x; xr = x; } }
  if (xl < 0 || xr - xl < 8 * u) return null;
  return { x: xl, y: yt, w: xr - xl + 1, h: yb - yt + 1 };
}

/** Luminance grid (GRID_W x GRID_H, box average, premultiplied by alpha) of an RGBA image. */
export function lumaGrid(img) {
  const out = new Float32Array(GRID_W * GRID_H), cnt = new Float32Array(GRID_W * GRID_H), { width: w, height: h, data: d } = img;
  for (let y = 0; y < h; y++) {
    const gy = Math.min(GRID_H - 1, Math.floor((y * GRID_H) / h));
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, g = Math.min(GRID_W - 1, Math.floor((x * GRID_W) / w));
      out[gy * GRID_W + g] += (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) * (d[o + 3] / 255); cnt[gy * GRID_W + g]++;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = cnt[i] ? out[i] / cnt[i] : 0;
  return out;
}

/** Normalised correlation of two grids, -1..1 (flat grids give 0). */
export function ncc(a, b) {
  let ma = 0, mb = 0; for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; } ma /= a.length; mb /= b.length;
  let s = 0, va = 0, vb = 0; for (let i = 0; i < a.length; i++) { const p = a[i] - ma, q = b[i] - mb; s += p * q; va += p * p; vb += q * q; }
  return va > 1e-6 && vb > 1e-6 ? s / Math.sqrt(va * vb) : 0;
}

/**
 * Compares a picture crop with the sprite signatures ([{ id, w, h, sig }], from tools/build-minimap-signatures.mjs).
 * Only sprites whose aspect ratio is within `aspectTol` take part. Best first: [{ id, score }].
 */
export function matchPicture(picture, sprites, { aspectTol = 0.07, top = 5 } = {}) {
  const aspect = picture.width / picture.height, grid = lumaGrid(picture), out = [];
  const take = (s) => { const a = s.aspect ?? s.w / s.h; if (Math.abs(a - aspect) / a <= aspectTol) out.push({ id: s.id, score: ncc(grid, s.sig) }); };
  if (sprites.byAspect) {            // sorted by aspect (prepareMapData): binary search, then only the neighbours are compared
    const lo = aspect / (1 + aspectTol) / (1 + aspectTol), hi = (aspect * (1 + aspectTol)) / (1 - aspectTol);
    let i = 0, j = sprites.length; while (i < j) { const m = (i + j) >> 1; if (sprites[m].aspect < lo) i = m + 1; else j = m; }
    for (; i < sprites.length && sprites[i].aspect <= hi; i++) take(sprites[i]);
  } else for (const s of sprites) take(s);
  return out.sort((p, q) => q.score - p.score).slice(0, top);
}

/**
 * Combines the title read (candidates from readMapTitle) with the picture match into one answer.
 * @param {{ id: number, name: string, street?: string }[]} titleCandidates
 * @param {{ id: number, score: number }[]} pictureMatches  best first
 * @param {Map<number, { id: number, name: string, street?: string }>} byId
 * @returns {{ id: number, name: string, street: string, confidence: number, via: string } | null}
 */
export function combine(titleCandidates, pictureMatches, byId, { strong = 0.9, sprite = 0.8, alone = 0.95, margin = 0.03 } = {}) {
  const row = (id, confidence, via) => { const m = byId.get(id); return m ? { id, name: m.name, street: m.street || "", confidence, via } : null; };
  const [p1, p2] = pictureMatches, score = (id) => pictureMatches.find((p) => p.id === id)?.score ?? null;
  if (titleCandidates.length === 1) {
    const c = titleCandidates[0].id, s = score(c);
    if (s != null && s >= sprite) return row(c, 0.97, "title+picture");
    if (p1 && p1.id !== c && p1.score >= strong) return null;          // the picture says another map firmly: refuse
    return row(c, 0.7, "title");
  }
  if (titleCandidates.length > 1 && p1) {
    const inList = pictureMatches.filter((p) => titleCandidates.some((c) => c.id === p.id) && p.score >= sprite);
    if (inList.length && (!p2 || inList[0].id !== p2.id) && inList[0].id === p1.id) return row(p1.id, 0.9, "picture among title candidates");
    return null;
  }
  if (p1 && p1.score >= alone && (!p2 || p1.score - p2.score >= margin)) return row(p1.id, 0.8, "picture");
  return null;
}
