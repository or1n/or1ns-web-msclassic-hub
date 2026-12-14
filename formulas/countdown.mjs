// Reads the countdown the game draws on a buff icon, from the templates in data/game/countdown-digits.json
// (made by tools/countdown/build-countdown.mjs from the recordings). Pure: no DOM, no files.
//
// An icon is given as 32 x 32 "cells" (the game's own pixels): cells[y * 32 + x] = { y, d, w }, the share (0..1) of that game pixel that is
// yellow, dark and white in the capture. Seconds 59..5 are the big yellow digits in the middle; whole minutes are the small white digit at
// the bottom left. Seconds 4..1 are never drawn by the game, so a icon that has no digits and is not greyed out is simply "up".
export const N = 32;
const YF = 0.3, DF = 0.5;

const around = (set) => { const out = new Set(); for (const k of set) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N && !set.has(y * N + x)) out.add(y * N + x); } return out; };

const SHIFTS = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
const moved = (set, dx, dy) => { const out = new Set(); for (const k of set) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N) out.add(y * N + x); } return out; };
/** A two-digit number is two parts: the capture's scale and offset can move one digit by a game pixel against the other, so each part is
 *  looked for at its own small shift. */
function parts(T) {
  const cols = [...new Set([...T].map((k) => k % N))].sort((p, q) => p - q), out = [];
  let cut = -1; for (let i = 1; i < cols.length; i++) if (cols[i] - cols[i - 1] > 1 && (cut < 0 || cols[i] - cols[i - 1] > cols[cut] - cols[cut - 1])) cut = i;
  const groups = cut < 0 ? [new Set(T)] : [new Set([...T].filter((k) => k % N < cols[cut])), new Set([...T].filter((k) => k % N >= cols[cut]))];
  for (const g of groups) if (g.size) out.push(g);
  return out;
}

/** Prepares the templates once. @param {{ seconds: Record<string, number[]>, minutes: Record<string, number[]> }} data */
export function prepare(data) {
  const make = (obj) => Object.entries(obj).map(([v, px]) => { const T = new Set(px), R = around(T), wide = new Set(R); R.forEach((k) => around(new Set([k])).forEach((q) => wide.add(q))); return { v: Number(v), T, R, wide }; });
  const seconds = make(data.seconds).map((o) => ({ ...o, parts: parts(o.T).map((g) => ({ T: g, R: around(g) })) }));
  return { seconds, minutes: make(data.minutes) };
}

/** The big seconds on an icon: { value, score } of the best template, or null when none fits (no seconds drawn). */
export function readSeconds(cells, prepared, minScore = 0.7) {
  const yellow = new Set(); for (let y = 8; y <= 24; y++) for (let x = 5; x <= 27; x++) if (cells[y * N + x].y >= YF) yellow.add(y * N + x);
  let best = null;
  for (const o of prepared.seconds) {
    let hit = 0, dark = 0, total = 0, ringN = 0; const near = new Set();
    for (const part of o.parts) {
      let top = null;
      for (const [dx, dy] of SHIFTS) {
        const T = dx || dy ? moved(part.T, dx, dy) : part.T, R = dx || dy ? moved(part.R, dx, dy) : part.R;
        let h = 0, d = 0; T.forEach((k) => { if (yellow.has(k)) h++; }); R.forEach((k) => { if (cells[k].d >= DF) d++; });
        const sc = h / T.size + 0.3 * (d / (R.size || 1));
        if (!top || sc > top.sc) top = { sc, h, d, T, R };
      }
      hit += top.h; dark += top.d; total += top.T.size; ringN += top.R.size;
      top.T.forEach((k) => near.add(k)); top.R.forEach((k) => near.add(k)); around(top.R).forEach((k) => near.add(k));
    }
    let extra = 0; yellow.forEach((k) => { if (!near.has(k)) extra++; });
    const score = hit / total + 0.3 * (dark / (ringN || 1)) - 0.5 * (extra / total);
    if (!best || score > best.score) best = { value: o.v, score };
  }
  return best && best.score >= minScore ? best : null;
}

/** The small minutes at the bottom left: { value, score } or null. */
export function readMinutes(cells, prepared, minScore = 0.6) {
  const white = new Set(); for (let y = 18; y <= 31; y++) for (let x = 0; x <= 15; x++) if (cells[y * N + x].w >= YF) white.add(y * N + x);
  let best = null;
  for (const o of prepared.minutes) {
    let hit = 0; o.T.forEach((k) => { if (white.has(k)) hit++; });
    const score = hit / (o.T.size + white.size - hit || 1);   // overlap over union: a digit that is part of another digit never ties with it
    if (!best || score > best.score) best = { value: o.v, score };
  }
  return best && best.score >= minScore ? best : null;
}

/** What an icon says about the buff: seconds left, whole minutes left, or neither (up, with no digit shown). */
export function readCountdown(cells, prepared) {
  const s = readSeconds(cells, prepared);
  if (s) return { kind: "seconds", seconds: s.value, score: s.score };
  const m = readMinutes(cells, prepared);
  if (m) return { kind: "minutes", minutes: m.value, score: m.score };
  return { kind: "none" };
}

/** 32 x 32 cells (shares of yellow, dark, white) from a Float32Array of r, g, b per game pixel. */
export function cellsFromRgb(patch) {
  const cells = new Array(N * N);
  for (let k = 0; k < N * N; k++) { const r = patch[k * 3], g = patch[k * 3 + 1], b = patch[k * 3 + 2];
    cells[k] = { y: r > 150 && g > 130 && b < 140 && r - b > 60 ? 1 : 0, d: (r + g + b) / 3 < 90 ? 1 : 0, w: r > 215 && g > 215 && b > 215 ? 1 : 0 }; }
  return cells;
}

/** The cells a reading covers (the digit and the ring around it), so the picture under the digits can be compared without them. */
export function digitCells(reading, prepared) {
  const out = new Set();
  if (reading?.kind === "seconds") { const o = prepared.seconds.find((q) => q.v === reading.seconds); if (o) { o.T.forEach((k) => out.add(k)); o.wide.forEach((k) => out.add(k)); } }
  else if (reading?.kind === "minutes") { const o = prepared.minutes.find((q) => q.v === reading.minutes); if (o) { o.T.forEach((k) => out.add(k)); o.wide.forEach((k) => out.add(k)); } }
  return out;
}
