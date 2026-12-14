// Reads the countdown the game draws on a buff icon, from the templates in data/game/countdown-digits.json
// (made by tools/countdown/build-countdown.mjs from the recordings). Pure: no DOM, no files.
//
// An icon is given as 32 x 32 "cells" (the game's own pixels): cells[y * 32 + x] = { y, d, w }, the share (0..1) of that game pixel that is
// yellow, dark and white in the capture. Seconds 59..5 are the big yellow digits in the middle; whole minutes are the small white digit at
// the bottom left. Seconds 4..1 are never drawn by the game, so a icon that has no digits and is not greyed out is simply "up".
export const N = 32;
const YF = 0.3, DF = 0.5;

const around = (set) => { const out = new Set(); for (const k of set) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N && !set.has(y * N + x)) out.add(y * N + x); } return out; };

/** Prepares the templates once. @param {{ seconds: Record<string, number[]>, minutes: Record<string, number[]> }} data */
export function prepare(data) {
  const make = (obj) => Object.entries(obj).map(([v, px]) => { const T = new Set(px), R = around(T), wide = new Set(R); R.forEach((k) => around(new Set([k])).forEach((q) => wide.add(q))); return { v: Number(v), T, R, wide }; });
  return { seconds: make(data.seconds), minutes: make(data.minutes) };
}

/** The big seconds on an icon: { value, score } of the best template, or null when none fits (no seconds drawn). */
export function readSeconds(cells, prepared, minScore = 0.7) {
  const yellow = new Set(); for (let y = 8; y <= 24; y++) for (let x = 5; x <= 27; x++) if (cells[y * N + x].y >= YF) yellow.add(y * N + x);
  let best = null;
  for (const o of prepared.seconds) {
    let hit = 0, dark = 0, extra = 0;
    o.T.forEach((k) => { if (yellow.has(k)) hit++; });
    o.R.forEach((k) => { if (cells[k].d >= DF) dark++; });
    yellow.forEach((k) => { if (!o.T.has(k) && !o.wide.has(k)) extra++; });
    const score = hit / o.T.size + 0.3 * (dark / o.R.size) - 0.5 * (extra / o.T.size);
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
