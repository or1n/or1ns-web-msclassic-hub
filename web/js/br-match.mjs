// Maple Watch reader: matching and the watch loop (split from buff-reader.mjs).
import "./br-record.mjs";
import { gameLooks, entryOf, templatesOf } from "/hub/js/game-looks.mjs";
import { $, AREA, SH, SRC, SW, pctx, prev, save } from "./br-core.mjs";
import { COLOR_MIN, set_lastColorDiff } from "./br-match2.mjs";

// ---- monitoring: the icon is followed at its spot; gone only after 3 misses; the time comes from the learned digits ----
// gone: not seen for GONE_MS (long enough to ride out the blinking of the last seconds, short enough to alert at once)
export const GONE_MS = 0, TICK_MS = 50;   // 20 looks a second, matching the capture; unchanged frames are skipped (see tick)
export let seenAt = {}, best = {};
export let was = {}, lastSec = {}, upSince = {}, pos = {};
// ---- full-resolution matching from the recordings ----
// Each buff is recognised by its own recorded frames (data/mwatch/recordings/<session>), at the size they really are on
// screen, in half-resolution grey (fast, still ~32 px per icon). The best matching frame also says how much time is left.
export let HALF = 1;   // the watched area is read at full resolution
export const nat = document.createElement("canvas"), nctx = nat.getContext("2d", { willReadFrequently: true });
export let NG = null, NW = 0, NH = 0;
export function takeNative() {
  const vw = SW(), vh = SH(); if (!vw) return false;
  const x0 = Math.round(AREA.x * vw), y0 = Math.round(AREA.y * vh), sw = Math.round(AREA.w * vw), sh = Math.round(AREA.h * vh);
  // a window bigger than the game's own 1366 px (Windows display scaling, a 4K screen) is read at the game's size: the icons then
  // have the size and look they were recorded at, and each look costs the same. Shrunk with averaging (sharp, not smeared).
  const RS = Math.min(1, 1366 / vw);
  NW = Math.max(1, Math.round(sw * RS)); NH = Math.max(1, Math.round(sh * RS));
  if (nat.width !== NW || nat.height !== NH) { nat.width = NW; nat.height = NH; }
  nctx.imageSmoothingEnabled = true; nctx.imageSmoothingQuality = "high"; nctx.drawImage(SRC(), x0, y0, sw, sh, 0, 0, NW, NH);
  const d = nctx.getImageData(0, 0, NW, NH).data; NG = new Float32Array(NW * NH * 3);
  for (let i = 0; i < NW * NH; i++) { NG[i * 3] = d[i * 4]; NG[i * 3 + 1] = d[i * 4 + 1]; NG[i * 3 + 2] = d[i * 4 + 2]; }
  buildIntegrals();
  // the preview is only drawn while you can see it, at most 4 times a second (drawing it every look cost as much as the matching)
  const now = performance.now();
  if (previewSeen && !document.hidden && now - lastPreview > 250) {
    lastPreview = now;
    if (prev.width !== NW || prev.height !== NH) { prev.width = NW; prev.height = NH; }
    pctx.drawImage(nat, 0, 0);
  }
  return true;
}
// the folder of a buff: the one it recorded into, else the newest folder named after it
let SESSIONS = null;
export async function sessionOf(b) {
  // the newest recording of the buff wins, also one followed from the game ("-live"): a skill levelled up lasts longer and shows
  // looks the older recording never had (Haste level 4: the 2-minute corner). A recording picked by hand (sessionPinned) stays.
  if (b.session && b.sessionPinned) return b.session;
  SESSIONS ??= await fetch("/api/mwatch/sessions").then((r) => r.json()).then((j) => j.sessions || []).catch(() => []);
  const slug = (b.name || "").replace(/[^A-Za-z0-9]+/g, "-");
  const hit = SESSIONS.filter((x) => x.endsWith("_" + slug) || x.endsWith("_" + slug + "-live")).sort().pop() || b.session;
  if (hit && hit !== b.session) { b.session = hit; save(); } return hit || null;
}
/** @type {any} */ (window).__holdReload = () => /** @type {any} */ ($("stop"))?.disabled === false;   // while sharing, a hub update waits instead of ending the share
export const TPL = {};   // per buff name: [{ t, left, w, g, m, src }]
// a buff with no recording is recognised from the game's own looks (frame, picture, shade 0..15); one with a recording keeps using it
async function gameTemplates(b) {
  const G = await gameLooks(), e = entryOf(G, b); if (!e) return null;
  if (b.gameId !== e.id) { b.gameId = e.id; save(); }
  const t = await templatesOf(G, e, b.liveDur || b.duration); if (t) { b.px = t[0].w; return TPL[b.name] = t; }
  return null;
}
export async function loadTemplates(b) {
  const ses = await sessionOf(b); if (!ses) return gameTemplates(b);
  const files = (await fetch(`/api/mwatch/frames?session=${encodeURIComponent(ses)}`).then((r) => r.json()).catch(() => ({}))).files || [];
  const timed = files.map((f) => ({ f, t: Number((f.match(/_(\d+(?:\.\d+)?)s/) || [])[1]) })).filter((x) => Number.isFinite(x.t) && !/_gone|_blink/.test(x.f));
  if (!timed.length) return gameTemplates(b);
  const t0 = timed[0].t, tEnd = timed[timed.length - 1].t + 1;
  // every 5 s, and every second of the last minute (the big seconds show then: one frame per number reads the time exactly)
  const pick = timed.filter((x, k) => k === 0 || tEnd - x.t <= 61 || Math.round(x.t - t0) % 5 === 0);
  const out = [], imgs = [];
  for (const x of pick) {
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `/api/mwatch/file?session=${encodeURIComponent(ses)}&file=${encodeURIComponent(x.f)}`; });
    if (img) imgs.push([x, img]);
  }
  // a recording can change its box size part way (Pumpkin Pie: 58, 63, then 66 px) while the icon keeps its scale: every frame
  // is cut to the smallest box, centred, so all frames show the icon at one scale
  const mW = Math.min(...imgs.map(([, im]) => im.width));
  for (const [x, img] of imgs) {
    const w = Math.max(8, Math.round(mW / 4 * HALF)), c = document.createElement("canvas"); c.width = c.height = w;
    const cx = c.getContext("2d", { willReadFrequently: true }), o = (img.width - mW) / 2; cx.drawImage(img, o, o, mW, mW, 0, 0, w, w);
    const d = cx.getImageData(0, 0, w, w).data, g = new Float32Array(w * w * 3), m = new Uint8Array(w * w);
    for (let k = 0; k < w * w; k++) { g[k * 3] = d[k * 4]; g[k * 3 + 1] = d[k * 4 + 1]; g[k * 3 + 2] = d[k * 4 + 2]; m[k] = d[k * 4 + 3] > 128 ? 1 : 0; }
    // the outer ring of a recorded frame is often the slot border or the next icon (blue edge pixels): only the inner icon counts
    { const e = Math.max(1, Math.round(w * .1)); for (let yy = 0; yy < w; yy++) for (let xx = 0; xx < w; xx++) if (xx < e || yy < e || xx >= w - e || yy >= w - e) m[yy * w + xx] = 0; }
    const over = b.frameLeft?.[x.f];   // edited by hand: what this frame means
    out.push({ f: x.f, t: x.t - t0, left: over ?? Math.max(0, tEnd - x.t), w, g, m, src: img.src });
  }
  // a picture that lost the icon (it moved away while recording: mostly black) teaches nothing and only drags matches down
  const lum = (tp) => { let v = 0, n = 0; for (let k = 0; k < tp.w * tp.w; k++) if (tp.m[k]) { v += tp.g[k * 3] + tp.g[k * 3 + 1] + tp.g[k * 3 + 2]; n++; } return n ? v / n / 3 : 0; };
  const L0 = Math.max(...out.slice(0, 5).map(lum)), good = out.filter((tp) => lum(tp) >= L0 * .35);
  if (good.length >= 5 && good.length < out.length) { b.badFrames = out.length - good.length; out.splice(0, out.length, ...good); }
  b.px = Math.round(out[0]?.w / HALF) || b.px; return TPL[b.name] = out;
}
// Colour-aware, scale-free comparison: the icon and the screen spot are compared on the same grid (the frames are resampled
// to the size found on screen), per colour channel with its own mean and contrast removed, so brightness, scaling blur and
// small shifts in shade do not matter, only the pattern of colours. Score = correlation over the three channels together.
// Summed-area tables of the watched area (per colour: sum and sum of squares), so the mean and contrast of any square under
// an icon cost 4 lookups instead of a pass over its pixels.
let II = null, II2 = null, previewSeen = true, lastPreview = 0;
new IntersectionObserver((e) => { previewSeen = e[0].isIntersecting; }).observe(prev);
function buildIntegrals() {
  const W1 = NW + 1, n = W1 * (NH + 1) * 3;
  if (!II || II.length !== n) { II = new Float64Array(n); II2 = new Float64Array(n); }
  for (let y = 0; y < NH; y++) {
    let r0 = 0, r1 = 0, r2 = 0, q0 = 0, q1 = 0, q2 = 0;
    const src = y * NW * 3, up = y * W1 * 3, cur = (y + 1) * W1 * 3;
    for (let x = 0; x < NW; x++) {
      const p = src + x * 3, a = NG[p], b = NG[p + 1], c = NG[p + 2];
      r0 += a; r1 += b; r2 += c; q0 += a * a; q1 += b * b; q2 += c * c;
      const o = cur + (x + 1) * 3, u = up + (x + 1) * 3;
      II[o] = II[u] + r0; II[o + 1] = II[u + 1] + r1; II[o + 2] = II[u + 2] + r2;
      II2[o] = II2[u] + q0; II2[o + 1] = II2[u + 1] + q1; II2[o + 2] = II2[u + 2] + q2;
    }
  }
}
// sum of (pixel - its mean)^2 over a square, all three colours
export function patchVar(x0, y0, s, sh = s) {
  const W1 = NW + 1, a = (y0 * W1 + x0) * 3, b = (y0 * W1 + x0 + s) * 3, c = ((y0 + sh) * W1 + x0) * 3, d = ((y0 + sh) * W1 + x0 + s) * 3, n = s * sh;
  let v = 0;
  for (let k = 0; k < 3; k++) { const S = II[d + k] - II[b + k] - II[c + k] + II[a + k], SS = II2[d + k] - II2[b + k] - II2[c + k] + II2[a + k]; v += SS - S * S / n; }
  return v;
}
// A template is normalised once (each colour's mean taken off, then scaled to length 1), over its inner square: the outer 10% ring
// is left out, as it holds the slot border or the next icon (the blue pixels that held Claw Booster at 48%). A match is then one
// multiply-add per pixel and colour, divided by the screen square's contrast from the tables: the same correlation as before, about 3x faster.
export function prepTpl(tp) {
  if (tp.z) return tp;
  const w = tp.w, e = Math.max(1, Math.round(w * .1)), s = w - 2 * e, n = s * s, mean = [0, 0, 0], z = new Float32Array(w * w * 3);
  for (let j = e; j < w - e; j++) for (let i = e; i < w - e; i++) { const q = (j * w + i) * 3; mean[0] += tp.g[q]; mean[1] += tp.g[q + 1]; mean[2] += tp.g[q + 2]; }
  for (let c = 0; c < 3; c++) mean[c] /= n;
  let nn = 0;
  for (let j = e; j < w - e; j++) for (let i = e; i < w - e; i++) { const q = (j * w + i) * 3; for (let c = 0; c < 3; c++) { const v = tp.g[q + c] - mean[c]; z[q + c] = v; nn += v * v; } }
  const k = nn > 0 ? 1 / Math.sqrt(nn) : 0; for (let q = 0; q < z.length; q++) z[q] *= k;
  tp.z = z; tp.e = e; tp.s = s;
  return tp;
}
// The top band of an icon: the countdown numbers (big seconds in the middle, small minutes bottom-left) never reach it, so it is
// the same picture every second of the buff. Finding a buff by its band needs one template, not one per second.
export function prepBand(tp) {
  if (tp.zb) return tp;
  prepTpl(tp);
  const w = tp.w, e = tp.e, bh = Math.max(3, Math.round(w * .36) - e), mean = [0, 0, 0], z = new Float32Array(w * w * 3), n = tp.s * bh;
  for (let j = e; j < e + bh; j++) for (let i = e; i < w - e; i++) { const q = (j * w + i) * 3; for (let c = 0; c < 3; c++) mean[c] += tp.g[q + c]; }
  for (let c = 0; c < 3; c++) mean[c] /= n;
  let nn = 0;
  for (let j = e; j < e + bh; j++) for (let i = e; i < w - e; i++) { const q = (j * w + i) * 3; for (let c = 0; c < 3; c++) { const v = tp.g[q + c] - mean[c]; z[q + c] = v; nn += v * v; } }
  const k = nn > 0 ? 1 / Math.sqrt(nn) : 0; for (let q = 0; q < z.length; q++) z[q] *= k;
  tp.zb = z; tp.bh = bh; return tp;
}
// Band templates to look with: the frame seen last time, the fresh icon, and frames a quarter, half and most of the way through
// (the grey fill grows over the buff, so one band does not fit every moment).
export function bandProbes(tpls, lastK = 0) {
  const n = tpls.length; return [...new Set([lastK, 0, n >> 2, n >> 1, Math.floor(n * .85)])].filter((k) => k >= 0 && k < n).map((k) => tpls[k]);
}
// The icon without its countdown numbers (big seconds in the middle, small minutes bottom-left): what tells one buff from another.
export const inDigits = (i, j, w) => (j >= w * .33 && j < w * .8 && i >= w * .1 && i < w * .9) || (j >= w * .62 && i < w * .38);
export function idAt(tp, x, y, fresh = null) {
  const w = tp.w, e = tp.e, g = tp.gl || tp.g; let n = 0; const ma = [0, 0, 0], mb = [0, 0, 0];
  // near-black pixels in the recording are left out: a recording made where the slot showed black (Pumpkin Pie) has black
  // where the screen now shows the grey slot; the icon itself is what counts
  const dark = (q) => g[q] < 30 && g[q + 1] < 30 && g[q + 2] < 30;
  const each = (f) => { for (let j = e; j < w - e; j++) for (let i = e; i < w - e; i++) { const q = (j * w + i) * 3; if (!inDigits(i, j, w) && !dark(q)) f(q, ((y + j) * NW + x + i) * 3); } };
  each((q, p) => { for (let c = 0; c < 3; c++) { ma[c] += g[q + c]; mb[c] += NG[p + c]; } n++; });
  for (let c = 0; c < 3; c++) { ma[c] /= n; mb[c] /= n; }
  let ab = 0, aa = 0, bb = 0;
  each((q, p) => { for (let c = 0; c < 3; c++) { const a = g[q + c] - ma[c], b = NG[p + c] - mb[c]; ab += a * b; aa += a * a; bb += b * b; } });
  if (!(aa > 0 && bb > 0)) return 0;
  // the pattern alone cannot tell look-alikes apart (Warrior and Speed Potion: one bottle, another colour): where the frame is
  // coloured, the screen's colour must point the same way (red-green, blue-green; brightness does not count). Measured on the
  // saved live picture: the right potion agrees 0.94-0.97, the other one 0.80-0.84, so below 0.92 costs 4x the shortfall.
  const c0 = tp.g; let dot = 0, mag = 0;
  // over the whole inner icon but the small minutes digit (the liquid sits where the big seconds go, which show only in the last minute)
  for (let j = e; j < w - e; j++) for (let i = e; i < w - e; i++) { if (j >= w * .62 && i < w * .38) continue; const q = (j * w + i) * 3, p = ((y + j) * NW + x + i) * 3; {
    const ta = c0[q] - c0[q + 1], tb = c0[q + 2] - c0[q + 1], tm = Math.hypot(ta, tb); if (tm < COLOR_MIN) continue;
    const la = NG[p] - NG[p + 1], lb = NG[p + 2] - NG[p + 1], lm = Math.hypot(la, lb); if (lm < 1) continue;
    dot += (ta * la + tb * lb) / tm; mag += lm;
  } }
  let strong = 0; for (let q = 0; q < c0.length; q += 3) if (Math.hypot(c0[q] - c0[q + 1], c0[q + 2] - c0[q + 1]) >= COLOR_MIN) strong++;
  const agree = strong >= 12 && mag > 150 ? dot / mag : 1; set_lastColorDiff(agree);
  return ab / Math.sqrt(aa * bb) - Math.max(0, .92 - agree) * 4;
}
export const set_pos = (v) => { pos = v; };
export const set_was = (v) => { was = v; };
export const set_lastSec = (v) => { lastSec = v; };
export const set_upSince = (v) => { upSince = v; };
