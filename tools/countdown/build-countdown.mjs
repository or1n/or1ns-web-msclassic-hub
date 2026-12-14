// The countdown numbers the game draws on a buff icon, rebuilt at the game's real icon size (32 x 32) from every saved recording.
//   node tools/countdown/build-countdown.mjs  ->  data/game/countdown-digits.json, data/sprites/countdown/, data/logs/countdown-check.json
// What the recordings show: with more than a minute left, the whole minutes (1..9) are drawn small at the bottom left of the icon;
// from 59 s down to 5 s the seconds are drawn big in the middle, in yellow. (Under 5 s the icon only blinks: 4..1 are never drawn.)
// Method: every frame is sampled at 32 x 32 (the capture is the icon box, 136 to 264 px wide), the digit pixels are what the icon
// itself does not have, and the time of each frame comes from its place in the recording (the first big-seconds frame is 59 s).
// The templates are the pixels two clean captures (Claw Booster, Haste) agree on; every other recording is then checked against them.
import { readdirSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode, encode } from "../png.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url));
const REC = join(HUB, "data/buffwatch/recordings/"), N = 32;
const SCALES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];
const isYellow = (p) => p[0] > 185 && p[1] > 165 && p[2] < 120;
const isWhite = (p) => p[0] > 215 && p[1] > 215 && p[2] > 215;
const SEC = { x: [5, 27], y: [8, 24] }, MIN = { x: [0, 15], y: [18, 31] };   // where the big seconds and the small minutes are drawn

function sample(file) {                                              // the frame at the icon's own 32 x 32 pixels
  const im = decode(file), s = im.w / N, px = new Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (Math.floor((y + 0.5) * s) * im.w + Math.floor((x + 0.5) * s)) * 4; px[y * N + x] = [im.rgba[i], im.rgba[i + 1], im.rgba[i + 2]]; }
  return { w: im.w, px };
}
const frames = (d) => readdirSync(join(REC, d)).filter((f) => /^f\d+_[\d.]+s\.png$/.test(f)).sort().map((f) => ({ f, t: Number(f.match(/_([\d.]+)s/)[1]) }));
const zone = (z, fn) => { const out = []; for (let y = z.y[0]; y <= z.y[1]; y++) for (let x = z.x[0]; x <= z.x[1]; x++) if (fn(y * N + x)) out.push(y * N + x); return out; };

// ---- seconds: 59 .. 5 ----
const recs = {};                                                      // recording -> { secs: {value: pixels}, t59, capture }
for (const d of readdirSync(REC).filter((x) => !x.startsWith("_") && !/mapchange/.test(x))) {
  const fr = frames(d); if (fr.length < 40) continue;
  const smp = fr.map((x) => sample(join(REC, d, x.f)));
  const base = new Set(); smp.slice(0, Math.max(5, fr.length >> 2)).forEach((s) => zone(SEC, (k) => isYellow(s.px[k])).forEach((k) => base.add(k)));   // the icon's own yellow
  const masks = smp.map((s) => zone(SEC, (k) => isYellow(s.px[k]) && !base.has(k)));
  const on = masks.findIndex((m) => m.length >= 7); if (on < 0 || masks.filter((m) => m.length >= 7).length < 20) continue;
  const t59 = fr[on].t, secs = {};
  fr.forEach((x, i) => { const rem = Math.round(59 - (x.t - t59)); if (rem >= 5 && rem <= 59 && masks[i].length >= 4) secs[rem] = masks[i]; });
  recs[d] = { secs, t59, capture: smp[0].w, fr, smp };
}
const refs = ["20261207-155630_Claw-Booster", "20261207-171435_Haste"].filter((d) => recs[d]);
if (refs.length < 2) throw new Error("the two reference recordings are missing");
const secT = {};
for (let v = 5; v <= 59; v++) { const a = recs[refs[0]].secs[v], b = recs[refs[1]].secs[v]; if (a && b) { const bs = new Set(b); secT[v] = a.filter((k) => bs.has(k)); } }

// ---- minutes: 1 .. 9 ----
const minVotes = {};
for (const [d, r] of Object.entries(recs)) {
  const byM = {};
  r.fr.forEach((x, i) => { const rem = Math.round(59 - (x.t - r.t59)); if (rem >= 60) (byM[Math.floor(rem / 60)] = byM[Math.floor(rem / 60)] || []).push(i); });
  for (const [m, idx] of Object.entries(byM)) {
    const pick = idx.filter((_, i) => i % 7 === 3).slice(0, 6), cnt = new Map();
    pick.forEach((i) => zone(MIN, (k) => isWhite(r.smp[i].px[k])).forEach((k) => cnt.set(k, (cnt.get(k) || 0) + 1)));
    (minVotes[m] = minVotes[m] || []).push({ d, mask: [...cnt].filter(([, c]) => c >= pick.length * 0.8).map(([k]) => k) });
  }
}
const minT = {};
for (const [m, list] of Object.entries(minVotes)) { const good = list.filter((e) => e.mask.length); if (good.length >= 2) { const sets = good.map((e) => new Set(e.mask)); minT[m] = [...sets[0]].filter((k) => sets.filter((s) => s.has(k)).length >= Math.ceil(sets.length * 0.6)); } }

// ---- cross-check every recording against the templates ----
const check = { note: "recall = share of the template's pixels the recording shows; precision = share of the recording's digit pixels that are in the template", seconds: {}, minutes: {} };
// a recording's icon box can sit one or two pixels off (and its first digit frame one second off), so each is checked at its best
// small shift; the shift found is reported because the watcher also has to find the icon itself
const shift = (arr, dx, dy) => arr.map((k) => ((((k / N) | 0) + dy) * N + (k % N) + dx));
for (const [d, r] of Object.entries(recs)) {
  let best = { f: -1 };
  for (let k = -1; k <= 1; k++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    let tp = 0, tm = 0, mm = 0, n = 0;
    for (const [v, mask] of Object.entries(r.secs)) { const t = secT[Number(v) + k]; if (!t) continue; const T = new Set(t); const m = shift(mask, dx, dy); tp += m.filter((q) => T.has(q)).length; tm += T.size; mm += m.length; n++; }
    const rec = tp / tm, pre = tp / mm, f = (2 * rec * pre) / (rec + pre || 1);
    if (f > best.f) best = { f, rec, pre, k, dx, dy, n };
  }
  check.seconds[d] = { capture: r.capture, frames: best.n, recall: +best.rec.toFixed(3), precision: +best.pre.toFixed(3), shiftX: best.dx, shiftY: best.dy, secondsOffset: best.k };
}
for (const [m, list] of Object.entries(minVotes)) check.minutes[m] = list.map((e) => ({ recording: e.d, pixels: e.mask.length, sameAsTemplate: minT[m] ? e.mask.length === minT[m].length && e.mask.every((k) => minT[m].includes(k)) : null }));

// ---- colours: the fill of the big seconds (median over the clean captures) ----
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const fills = []; for (const d of refs) for (const x of Object.entries(recs[d].secs)) { const i = recs[d].fr.findIndex((q) => Math.round(59 - (q.t - recs[d].t59)) === Number(x[0])); if (i >= 0) x[1].forEach((k) => fills.push(recs[d].smp[i].px[k])); }
const fill = [0, 1, 2].map((c) => med(fills.map((p) => p[c])));

// ---- write: data, sprites (1x = real pixels, xN = N x N blocks), report ----
const ring = (set) => { const out = new Set(); for (const k of set) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N && !set.has(y * N + x)) out.add(y * N + x); } return out; };
function sprite(mask, fillRGB, outRGB) {
  const px = new Uint8Array(N * N * 4), set = new Set(mask);
  for (const k of ring(set)) px.set([...outRGB, 255], k * 4);
  for (const k of set) px.set([...fillRGB, 255], k * 4);
  return px;
}
const up = (px, S) => { const w = N * S, out = new Uint8Array(w * w * 4); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) out.set(px.subarray((((y / S) | 0) * N + ((x / S) | 0)) * 4, (((y / S) | 0) * N + ((x / S) | 0)) * 4 + 4), (y * w + x) * 4); return out; };
const OUT = join(HUB, "data/sprites/countdown/"), BLACK = [0, 0, 0];
for (const [kind, T, rgb] of [["seconds", secT, fill], ["minutes", minT, [255, 255, 255]]]) for (const [v, mask] of Object.entries(T)) {
  const px = sprite(mask, rgb, BLACK);
  for (const S of SCALES) { const dir = join(OUT, kind, "x" + S); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, v + ".png"), encode(N * S, N * S, S === 1 ? px : up(px, S))); }
}
mkdirSync(join(HUB, "data/logs"), { recursive: true });
writeFileSync(join(HUB, "data/game/countdown-digits.json"), JSON.stringify({ note: "pixel index = y * 32 + x on the game's 32 x 32 buff icon. Seconds are drawn 59..5 (yellow, middle); whole minutes 1..9 (white, bottom left). The outline is the one-pixel ring around each digit.", icon: N, secondsFill: fill, seconds: secT, minutes: minT }));
writeFileSync(join(HUB, "data/logs/countdown-check.json"), JSON.stringify(check, null, 1));
console.log(`seconds templates ${Object.keys(secT).length}/55, minutes templates ${Object.keys(minT).length}, fill rgb ${fill.join(",")}`);
for (const [d, c] of Object.entries(check.seconds)) console.log(d.padEnd(38), `capture ${c.capture}px  frames ${c.frames}  recall ${c.recall}  precision ${c.precision}  shift ${c.shiftX},${c.shiftY}  seconds ${c.secondsOffset}`);
