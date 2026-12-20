// Reads the character level from the status bar's bitmap level font (UI/StatusBar.img/lvNumber, 11 x 13 digits) in a picture of the game window.
// Pure: no DOM, no files. The glyphs are coloured pictures with transparency, so a glyph is matched on its OPAQUE pixels only: the mean colour distance between
// the glyph and the picture under it. The box is read left to right, each digit is the best glyph at that x (and 1 px either side), and anything below the
// thresholds is "unknown", never a guess. The picture must be at the game's own size (scale it by k first, as every reader does).
//
//   const L = readLevel(rgba, w, h, { x, y, w: boxW }, glyphs);   // glyphs: { "0": { w, h, rgba }, ... }  ->  { level, digits, score } or null

export const MAX_DIST = 26, MIN_GAP = 2;   // mean colour distance (0..255) allowed for the best glyph, and how much better than the runner-up it must be

/** Mean colour distance between the glyph and the picture under it (the level glyphs carry their own plate, so every pixel counts); Infinity when it falls outside the picture. */
function dist(img, iw, ih, gl, x0, y0) {
  let sum = 0, n = 0;
  for (let y = 0; y < gl.h; y++) for (let x = 0; x < gl.w; x++) {
    const gi = (y * gl.w + x) * 4; if (gl.rgba[gi + 3] < 128) continue;
    const xx = x0 + x, yy = y0 + y; if (xx < 0 || yy < 0 || xx >= iw || yy >= ih) return Infinity;
    const pi = (yy * iw + xx) * 4; sum += (Math.abs(img[pi] - gl.rgba[gi]) + Math.abs(img[pi + 1] - gl.rgba[gi + 1]) + Math.abs(img[pi + 2] - gl.rgba[gi + 2])) / 3; n++;
  }
  return n ? sum / n : Infinity;
}

/** @param {Uint8Array} rgba picture at game size @param {number} w @param {number} h @param {{x:number,y:number,w:number}} box where the number starts (top-left) and the most width it can take @param {Record<string,{w:number,h:number,rgba:Uint8Array}>} glyphs */
export function readLevel(rgba, w, h, box, glyphs, spacing = 0) {
  const names = Object.keys(glyphs).filter((k) => /^\d$/.test(k)); let x = box.x, digits = "", worst = 0;
  while (x < box.x + box.w && digits.length < 3) {
    let best = null, second = Infinity;
    for (const dx of [0, 1, -1]) for (const c of names) { const g = glyphs[c], d = dist(rgba, w, h, g, x + dx, box.y); if (!best || d < best.d) { if (best && best.c !== c) second = Math.min(second, best.d); best = { c, d, dx }; } else if (c !== best.c) second = Math.min(second, d); }
    if (!best || best.d > MAX_DIST || second - best.d < MIN_GAP) break;
    digits += best.c; worst = Math.max(worst, best.d); x += best.dx + glyphs[best.c].w + spacing;
  }
  const level = digits ? Number(digits) : null;
  return level >= 1 && level <= 300 ? { level, digits, score: worst } : null;
}
