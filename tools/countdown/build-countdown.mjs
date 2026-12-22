// The countdown numbers the game draws on a buff icon, rebuilt at the game's real icon size (32 x 32) from every saved recording.
//   node tools/countdown/build-countdown.mjs  ->  data/game/countdown-digits.json, data/sprites/countdown/, data/logs/countdown-check.json
// What the recordings show: with more than a minute left, the whole minutes (1..9) are drawn small at the bottom left of the icon;
// from 59 s down to 5 s the seconds are drawn big in the middle, in yellow. (Under 5 s the icon only blinks: 4..1 are never drawn.)
// Method: every frame is sampled at 32 x 32 (the capture is the icon box, 136 to 264 px wide), the digit pixels are what the icon
// itself does not have, and the time of each frame comes from its place in the recording (the first big-seconds frame is 59 s).
// The templates are the pixels two clean captures (Claw Booster, Haste) agree on; every other recording is then checked against them.
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode, encode } from "../png.mjs";
import { prepare, readSeconds as readSec } from "../../../maple-watch/formulas/countdown.mjs";
import { renderLook } from "../../../maple-watch/formulas/buff-icons.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url));
const REC = join(HUB, "data/mwatch/recordings/"), N = 32;
const SCALES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16];
const isYellow = (p) => p[0] > 185 && p[1] > 165 && p[2] < 120;
const YF = 0.3;                                                      // a game pixel is yellow when at least this share of its block in the capture is
const SEC = { x: [5, 27], y: [8, 24] }, MIN = { x: [0, 15], y: [18, 31] };   // where the big seconds and the small minutes are drawn

/** The frame on the icon's own 32 x 32 grid. p = { f: size factor, ox, oy: offset in capture pixels }: a capture box is never exactly the
 *  icon, and an offset of less than one game pixel decides which game pixel a thin digit stroke lands on. */
function sampleAt(im, p = { f: 1, ox: 0, oy: 0 }) {
  const sx = (im.w / N) * (p.fx ?? p.f), sy = (im.h / N) * (p.fy ?? p.f), px = new Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const x0 = Math.floor(p.ox + x * sx), x1 = Math.max(x0 + 1, Math.floor(p.ox + (x + 1) * sx)), y0 = Math.floor(p.oy + y * sy), y1 = Math.max(y0 + 1, Math.floor(p.oy + (y + 1) * sy));
    let n = 0, yf = 0, df = 0, wf = 0, r = 0, g = 0, b = 0;
    for (let yy = Math.max(0, y0); yy < Math.min(im.h, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(im.w, x1); xx++) {
      const i = (yy * im.w + xx) * 4, R = im.rgba[i], G = im.rgba[i + 1], B = im.rgba[i + 2]; n++; r += R; g += G; b += B;
      if (R > 150 && G > 130 && B < 140 && R - B > 60) yf++; if ((R + G + B) / 3 < 90) df++; if (R > 215 && G > 215 && B > 215) wf++;
    }
    n = n || 1; px[y * N + x] = [Math.round(r / n), Math.round(g / n), Math.round(b / n), yf / n, df / n, wf / n];   // colour, then the share of the block that is yellow / dark / white
  }
  return { w: im.w, px };
}
// ---- where the icon is in a recording: found from the buff's own picture, per capture size (a recording's box can change size part way) ----
const HUD = JSON.parse(readFileSync(join(HUB, "data/game/hud.json"), "utf8")), PLATE = decode(join(HUB, "data/sprites/ui/BuffIcon/IconBase/0.png"));
const SHADES = Array.from({ length: 16 }, (_, k) => decode(join(HUB, `data/sprites/ui/SkillIcon/CoolTime/${k}.png`)));
function picOf(name) {
  const s = (HUD.buffs.skills || []).find((q) => q.name === name && existsSync(join(HUB, `data/sprites/skills/${String(q.id).padStart(7, "0")}/icon.png`)));
  if (s) return { im: decode(join(HUB, `data/sprites/skills/${String(s.id).padStart(7, "0")}/icon.png`)), ox: -(s.icon?.originX ?? 0), oy: N - (s.icon?.originY ?? N) };
  const i = (HUD.buffs.items || []).find((q) => q.name === name && existsSync(join(HUB, `data/sprites/hud/buff-items/${q.id}.png`)));
  return i ? { im: decode(join(HUB, `data/sprites/hud/buff-items/${i.id}.png`)), ox: -i.originX, oy: N - i.originY } : null;
}
const buffNameOf = (dir) => dir.replace(/^\d{8}-\d{6}_/, "").replace(/-live$/, "").replace(/-/g, " ");
/** scale and offset (capture pixels) that lay the game's own icon over these frames best; frames = images of one capture size, early in the buff (little shade). */
function iconGeometry(ims, pic, ks = [-1, 0, 1]) {
  if (!pic) return null;
  const looks = ks.map((k) => renderLook(PLATE, pic, SHADES, k)), w = ims[0].w, base = w / N;
  const err = (im, look, s, ox, oy, step) => {
    let e = 0, n = 0;
    for (let cy = 0; cy < im.h; cy += step) for (let cx = 0; cx < im.w; cx += step) {
      const nx = Math.floor((cx - ox) / s), ny = Math.floor((cy - oy) / s); if (nx < 2 || ny < 2 || nx > 29 || ny > 29) continue;
      const i = (cy * im.w + cx) * 4, o = (ny * N + nx) * 3; e += Math.abs(im.rgba[i] - look[o]) + Math.abs(im.rgba[i + 1] - look[o + 1]) + Math.abs(im.rgba[i + 2] - look[o + 2]); n++;
    }
    return n > 200 ? e / n / 3 : 1e9;
  };
  const total = (s, ox, oy, step) => Math.min(...looks.map((l) => ims.reduce((a, im) => a + err(im, l, s, ox, oy, step), 0) / ims.length));
  let best = { e: 1e9, s: base, ox: 0, oy: 0 };
  const coarse = ks.length > 3 ? 6 : 4;
  for (let s = base * 0.8; s <= base * 1.3; s += base * 0.025) for (let ox = -Math.round(base * 5); ox <= Math.round(base * 5); ox += 3) for (let oy = -Math.round(base * 5); oy <= Math.round(base * 5); oy += 3) { const e = total(s, ox, oy, coarse); if (e < best.e) best = { e, s, ox, oy }; }
  for (let s = best.s - base * 0.03; s <= best.s + base * 0.03; s += base * 0.005) for (let ox = best.ox - 3; ox <= best.ox + 3; ox++) for (let oy = best.oy - 3; oy <= best.oy + 3; oy++) { const e = total(s, ox, oy, 2); if (e < best.e) best = { e, s, ox, oy }; }
  return { fx: best.s / base, fy: best.s / base, ox: best.ox, oy: best.oy, fit: +best.e.toFixed(1) };
}
/** @returns {Array<{ f: string, t: number, im?: any, p?: any }>} */
const frames = (d) => readdirSync(join(REC, d)).filter((f) => /^f\d+_[\d.]+s\.png$/.test(f)).sort().map((f) => ({ f, t: Number(f.match(/_([\d.]+)s/)[1]) }));
const zone = (z, fn) => { const out = []; for (let y = z.y[0]; y <= z.y[1]; y++) for (let x = z.x[0]; x <= z.x[1]; x++) if (fn(y * N + x)) out.push(y * N + x); return out; };

// ---- seconds: 59 .. 5 ----
const late = [];
const recs = {};                                                      // recording -> frames, time of the first big seconds, calibration
for (const d of readdirSync(REC).filter((x) => !x.startsWith("_") && !/mapchange/.test(x))) {
  const fr = frames(d); if (fr.length < 40) continue;
  fr.forEach((x) => { x.im = decode(join(REC, d, x.f)); });
  fr.forEach((x) => { x.p = { f: 1, ox: 0, oy: 0 }; });
  const smp0 = fr.map((x) => sampleAt(x.im, x.p));
  const base = new Set(); smp0.slice(0, Math.max(5, fr.length >> 2)).forEach((s) => zone(SEC, (k) => s.px[k][3] >= YF).forEach((k) => base.add(k)));   // the icon's own yellow
  const m0 = smp0.map((s) => zone(SEC, (k) => s.px[k][3] >= YF && !base.has(k)));
  const on = m0.findIndex((m) => m.length >= 5); if (on < 0 || m0.filter((m) => m.length >= 5).length < 15) { late.push({ d, fr }); continue; }
  recs[d] = { fr, t59: fr[on].t, capture: fr[0].im.w, p: { f: 1, ox: 0, oy: 0 } };
}
/** The icon's own yellow in the digit place, per capture size (the first quarter of each size's frames, before any big digits). */
function ownYellow(fr, smp) {
  const out = {}, groups = {}; fr.forEach((x, i) => { (groups[x.im.w] = groups[x.im.w] || []).push(i); });
  for (const [w, idx] of Object.entries(groups)) { const b = new Set(); idx.slice(0, Math.max(5, idx.length >> 2)).forEach((i) => zone(SEC, (k) => smp[i].px[k][3] >= YF).forEach((k) => b.add(k))); out[w] = b; }
  return out;
}
const remOf = (r, x) => Math.round(59 - (x.t - r.t59));
function grab(r) {                                                    // seconds masks with the recording's own calibration
  const smp = r.fr.map((x) => sampleAt(x.im, x.p)), baseW = ownYellow(r.fr, smp);
  r.smp = smp; r.secs = {};
  r.fr.forEach((x, i) => { const rem = remOf(r, x); if (rem < 5 || rem > 59) return; const base = baseW[x.im.w], m = zone(SEC, (k) => smp[i].px[k][3] >= YF && !base.has(k)); if (m.length >= 4) r.secs[rem] = m; });
}
const refs = ["20261207-155630_Claw-Booster", "20261207-171435_Haste"].filter((d) => recs[d]);
if (refs.length < 2) throw new Error("the two reference recordings are missing");
refs.forEach((d) => grab(recs[d]));
const secT = {};
for (let v = 5; v <= 59; v++) { const a2 = recs[refs[0]].secs[v], b2 = recs[refs[1]].secs[v]; if (a2 && b2) { const bs = new Set(b2); secT[v] = a2.filter((k) => bs.has(k)); } }
const prepared = prepare({ seconds: secT, minutes: {} });
const readSeconds = (px) => { const r = readSec(px.map((p) => ({ y: p[3], d: p[4], w: p[5] })), prepared, -9); return r ? { v: r.value, sc: r.score } : { v: -1, sc: -9 }; };
// a recording whose icon has yellow of its own: its first digits are found by reading, every confident read votes for when 59 was
for (const { d, fr } of late) {
  const pic = picOf(buffNameOf(d)), geo = {}, early = fr.slice(0, Math.max(6, fr.length >> 3));
  for (const w of new Set(fr.map((x) => x.im.w))) {
    const own = fr.filter((x) => x.im.w === w), first = own.length === fr.filter((x) => x === own[0]).length && early.includes(own[0]);
    const pick = early.filter((x) => x.im.w === w).length ? early.filter((x) => x.im.w === w).slice(0, 3) : [own[0], own[own.length >> 1], own[own.length - 1]].filter(Boolean);
    const g = iconGeometry(pick.map((x) => x.im), pic, early.some((x) => x.im.w === w) ? [-1, 0, 1] : [-1, 2, 5, 8, 11, 14]); geo[w] = g && g.fit < 60 ? g : { f: 1, ox: 0, oy: 0 }; void first;   // a poor fit (shaded or covered icon) falls back to the capture's own box
  }
  fr.forEach((x) => { x.p = geo[x.im.w] ?? { f: 1, ox: 0, oy: 0 }; });
  const smp0 = fr.map((x) => sampleAt(x.im, x.p)), baseW = ownYellow(fr, smp0);
  const votes = {}; fr.forEach((x, i) => { const base = baseW[x.im.w], px = smp0[i].px.map((p, k) => (base.has(k) ? [p[0], p[1], p[2], 0, p[4], p[5]] : p)), g = readSeconds(px); if (g.sc > 0.6 && g.v > 0) { const t59 = x.t + (g.v - 59); votes[t59] = (votes[t59] || 0) + 1; } });
  const top = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]; console.log("late", d.slice(9), "geometry", JSON.stringify(geo), "best votes", top ? top.join(" x") : "none"); if (!top || top[1] < 12) continue;
  recs[d] = { fr, t59: Number(top[0]), capture: fr[0].im.w, p: fr[0].p, registered: true };
}
// every other recording: its size, offset (finer than one game pixel) and second are searched so its digits land on the templates
function calibrate(r) {
  const s0 = r.capture / N, reach = Math.ceil(s0 * 1.5), want = [52, 44, 36, 28, 20, 12, 7];
  let best = { sc: -1 };
  for (const k of [0]) {
    const pick = r.fr.filter((x) => want.includes(remOf(r, x) + k)).map((x) => ({ x, t: new Set(secT[remOf(r, x) + k] || []) }));
    for (let fx = 0.97; fx <= 1.0301; fx += 0.01) for (let fy = 0.97; fy <= 1.0301; fy += 0.01) for (let ox = -reach; ox <= reach; ox++) for (let oy = -reach; oy <= reach; oy++) {
      let sc = 0; const p = { fx, fy, ox, oy };
      for (const q of pick) { const m = new Set(zone(SEC, (kk) => { const s = sampleAt1(q.x.im, p, kk); return isYellow(s); })); let tp = 0; m.forEach((kk) => { if (q.t.has(kk)) tp++; }); sc += (2 * tp) / (m.size + q.t.size || 1); }
      sc /= pick.length || 1; if (sc > best.sc) best = { sc, fx, fy, ox, oy, k };
    }
  }
  return best;
}
function sampleAt1(im, p, k) {                                        // one pixel of the 32 x 32 grid (fast path for the search)
  const sx = (im.w / N) * p.fx, sy = (im.h / N) * p.fy, x = k % N, y = (k / N) | 0, cx = Math.min(im.w - 1, Math.max(0, Math.floor(p.ox + (x + 0.5) * sx))), cy = Math.min(im.h - 1, Math.max(0, Math.floor(p.oy + (y + 0.5) * sy))), i = (cy * im.w + cx) * 4;
  return [im.rgba[i], im.rgba[i + 1], im.rgba[i + 2]];
}
for (const [d, r] of Object.entries(recs)) {
  if (refs.includes(d)) { r.calib = { sc: 1, k: 0 }; continue; }
  if (r.registered) { r.calib = { sc: r.fr[0].p.fit ?? 0, k: 0 }; grab(r); continue; }      // registered on the icon picture above
  const c = calibrate(r); r.p = { fx: c.fx, fy: c.fy, ox: c.ox, oy: c.oy }; r.fr.forEach((x) => { x.p = r.p; }); r.t59 += c.k; r.calib = c; grab(r);
}

// what number is on a frame? the template that fits best (this is also the recognition the watcher will do); a recording's seconds are then
// lined up by what its frames show, not by their time stamps
for (const r of Object.values(recs)) {
  const diffs = {}; r.fr.forEach((x, i) => { const rem = remOf(r, x); if (rem < 8 || rem > 56) return; const g = readSeconds(r.smp[i].px); if (g.sc > 0.7) { const df = g.v - rem; diffs[df] = (diffs[df] || 0) + 1; } });
  const top = Object.entries(diffs).sort((a, b) => b[1] - a[1])[0]; r.k = top ? Number(top[0]) : 0; r.t59 += r.k; r.diffs = diffs;
  let hit = 0, n = 0; const wrong = []; r.fr.forEach((x, i) => { const rem = remOf(r, x); if (rem < 5 || rem > 59) return; n++; const g = readSeconds(r.smp[i].px); if (g.v === rem) hit++; else wrong.push(`${rem}->${g.v}`); }); const within1 = r.fr.reduce((c, x, i) => { const rem = remOf(r, x); if (rem < 5 || rem > 59) return c; const g = readSeconds(r.smp[i].px); return c + (Math.abs(g.v - rem) <= 1 ? 1 : 0); }, 0);
  const seq = r.fr.map((x, i) => ({ rem: remOf(r, x), g: readSeconds(r.smp[i].px).v })).filter((q) => q.rem >= 5 && q.rem <= 59 && q.g > 0); let steps = 0, okSteps = 0;
  for (let i = 1; i < seq.length; i++) { steps++; const dlt = seq[i - 1].g - seq[i].g; if (dlt === 0 || dlt === 1 || dlt === 2) okSteps++; }
  r.read = { hit, n, within1s: within1, countsDownSmoothly: `${okSteps}/${steps}`, wrong };
}

// ---- minutes: 1 .. 9: a minute shows for 61..120 s left (1), 121..180 (2) ...; at 60 s the icon shows nothing, then the seconds start at 59 ----
const minVotes = {};
for (const [d, r] of Object.entries(recs)) {
  const byM = {};
  r.fr.forEach((x, i) => { const rem = remOf(r, x); if (rem >= 61) { const m = Math.ceil((rem - 60) / 60); (byM[m] = byM[m] || []).push(i); } });
  for (const [m, idx] of Object.entries(byM)) {
    const pick = idx.filter((_, i) => i % 5 === 2).slice(0, 8), cnt = new Map();
    pick.forEach((i) => zone(MIN, (k) => r.smp[i].px[k][5] >= YF).forEach((k) => cnt.set(k, (cnt.get(k) || 0) + 1)));
    (minVotes[m] = minVotes[m] || []).push({ d, frames: idx.length, mask: [...cnt].filter(([, c]) => c >= pick.length * 0.8).map(([k]) => k) });
  }
}
const minT = {};
for (const [m, list] of Object.entries(minVotes)) { const good = list.filter((e) => e.mask.length && e.frames >= 8); if (good.length) { const sets = good.map((e) => new Set(e.mask)); minT[m] = [...sets[0]].filter((k) => sets.filter((q) => q.has(k)).length >= Math.ceil(sets.length * 0.6)); } }

function ring(set) { const out = new Set(); for (const k of set) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N && !set.has(y * N + x)) out.add(y * N + x); } return out; }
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
  // the digit itself, judged without removing the icon's own colours: template pixels are yellow, the ring around the digit is dark
  let yel = 0, yelN = 0, dark = 0, darkN = 0, ok = 0;
  let tol = 0;
  r.fr.forEach((x, i) => { const v = remOf(r, x), t = secT[v]; if (!t || v < 5 || v > 59) return; let strict = false, loose = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {                // the icon box can sit one game pixel off: look at each of the nine places
      const T = new Set(t.map((k) => k + dy * N + dx)), ringSet = ring(T); let fy = 0, fd = 0;
      T.forEach((k) => { const p = r.smp[i].px[k]; if (p && p[3] >= YF) fy++; });
      ringSet.forEach((k) => { const p = r.smp[i].px[k]; if (p && p[4] >= 0.5) fd++; });
      const pass = fy / T.size >= 0.8 && fd / ringSet.size >= 0.6;
      if (pass && dx === 0 && dy === 0) strict = true; if (pass) loose = true;
    }
    t.forEach((k) => { const p = r.smp[i].px[k]; yelN++; if (p[3] >= YF) yel++; });
    if (strict) ok++; if (loose) tol++; if (!loose) (r.failed = r.failed || []).push(v); });
  r.tol = tol;
  const digit = { failedValues: (r.failed || []).sort((a, b) => b - a), yellowShare: +(yel / yelN).toFixed(3), darkRingShare: +(dark / darkN).toFixed(3), framesMatchingExactly: ok, framesMatchingWithin1px: tol, framesNot: (r.failed || []).length };
  check.seconds[d] = { read: r.read, lineUp: { secondsOffset: r.k, votes: r.diffs }, digit, capture: r.capture, calibration: { sizeX: +(r.p.fx ?? 1).toFixed(2), sizeY: +(r.p.fy ?? 1).toFixed(2), offsetX: r.p.ox, offsetY: r.p.oy, secondsOffset: r.calib?.k ?? 0, fit: r.calib ? +r.calib.sc.toFixed(2) : 1 }, frames: best.n, recall: +best.rec.toFixed(3), precision: +best.pre.toFixed(3), shiftX: best.dx, shiftY: best.dy, secondsOffset: best.k };
}
for (const [m, list] of Object.entries(minVotes)) check.minutes[m] = list.map((e) => ({ recording: e.d, pixels: e.mask.length, sameAsTemplate: minT[m] ? e.mask.length === minT[m].length && e.mask.every((k) => minT[m].includes(k)) : null }));

// ---- colours: the fill of the big seconds (median over the clean captures) ----
const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length * 0.85)];   // the fill colour is the bright end: a block's mean is dulled by the outline next to it
const fills = []; for (const d of refs) { const r = recs[d]; r.fr.forEach((x, i) => { const m = r.secs[remOf(r, x)]; if (m) m.forEach((k) => fills.push(r.smp[i].px[k])); }); }
const fill = [0, 1, 2].map((c) => med(fills.map((p) => p[c])));

// ---- write: data, sprites (1x = real pixels, xN = N x N blocks), report ----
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
  for (const S of SCALES) { const dir = join(OUT, String(kind), "x" + S); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, String(v) + ".png"), encode(N * S, N * S, S === 1 ? px : up(px, S))); }
}
mkdirSync(join(HUB, "data/logs"), { recursive: true });
writeFileSync(join(HUB, "data/game/countdown-digits.json"), JSON.stringify({ note: "pixel index = y * 32 + x on the game's 32 x 32 buff icon. Seconds are drawn 59..5 (yellow, middle); whole minutes 1..9 (white, bottom left). The outline is the one-pixel ring around each digit.", icon: N, secondsFill: fill, seconds: secT, minutes: minT }));
writeFileSync(join(HUB, "data/logs/countdown-check.json"), JSON.stringify(check, null, 1));
console.log(`seconds templates ${Object.keys(secT).length}/55, minutes templates ${Object.keys(minT).length}, fill rgb ${fill.join(",")}`);
for (const [d, c] of Object.entries(check.seconds)) console.log(d.padEnd(38), `capture ${c.capture}px  frames ${c.frames}  calib ${JSON.stringify(c.calibration)}  read ${c.read.hit}/${c.read.n} (within 1 s ${c.read.within1s}, smooth ${c.read.countsDownSmoothly}) offset ${c.lineUp.secondsOffset}  digit exact ${c.digit.framesMatchingExactly} / within-1px ${c.digit.framesMatchingWithin1px} of ${c.digit.framesMatchingWithin1px + c.digit.framesNot}  yellow ${c.digit.yellowShare}  ring ${c.digit.darkRingShare}  recall ${c.recall}  precision ${c.precision}  shift ${c.shiftX},${c.shiftY}  seconds ${c.secondsOffset}`);
