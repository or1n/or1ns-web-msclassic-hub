// Maple Watch reader: template search and checking buffs (split from buff-reader.mjs).
import "./br-match.mjs";
import { AREA as WATCHED, preset as presetNow } from "./br-core.mjs";
import { was as wasUp, pos as posNow, best as bestNow, seenAt as seenNow, NW as nativeW, NH as nativeH, lastSec as secsNow } from "./br-match.mjs";
import { readRecord } from "/hub/js/last-read.mjs";
import { $, SH, SRC, SW, banner, endAlert, frameAt, frameCount, frozenShown, lastSearch, preset, save, set_frozenShown, takeArea, useProc } from "./br-core.mjs";
import { postJson, rec, recordTick } from "./br-record.mjs";
import { GONE_MS, NG, NH, NW, TPL, bandProbes, best, idAt, inDigits, lastSec, loadTemplates, nat, patchVar, pos, prepBand, prepTpl, seenAt, takeNative, upSince, was } from "./br-match.mjs";
import { SIZES, digLearn, digRead, eliminate, followOn, followSure, recW, rememberSize, setStatus, sizeKey } from "./br-digits.mjs";
import { countdownStep, recast } from "./br-ui.mjs";

let busy = false;
export const known = {}, lastK = {};   // last spot each buff was seen, kept after it is gone: a recast shows up there
export let lastColorDiff = 1, COLOR_MIN = 45;   // only clearly coloured pixels (a potion's liquid, the green +), not a tinted slot background
// Learning from itself: a sure match (90% or more) blends the live icon into that frame, 1/8 at a time, outside the number
// areas (the numbers differ by a few seconds within one frame), so the frames come to look like the icon on this screen
// (its background, scaling and colours) and the match % climbs. About one frame a second per buff: almost no work.
const learnAt = {};
function learn(tp, x, y) {
  const now = Date.now(), key = tp.f + "@" + tp.w; if (now - (learnAt[key] || 0) < 1000) return; learnAt[key] = now;
  // into its own copy, used only to tell which buff it is: the recorded frame stays as it was for reading the time
  const w = tp.w, a = 1 / 8, gl = tp.gl ??= Float32Array.from(tp.g);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    if (inDigits(i, j, w)) continue;
    const q = (j * w + i) * 3, p = ((y + j) * NW + x + i) * 3;
    for (let c = 0; c < 3; c++) gl[q + c] += (NG[p + c] - gl[q + c]) * a;
  }
  perf.learned = (perf.learned || 0) + 1;
}
function bandAt(tp, x, y, st = 1) {
  prepBand(tp);
  const w = tp.w, e = tp.e, z = tp.zb; let dot = 0, cnt = 0;
  for (let j = e; j < e + tp.bh; j += st) { const r = ((y + j) * NW + x) * 3, t = j * w; for (let i = e; i < w - e; i += st) { const p = r + i * 3, q = (t + i) * 3; dot += NG[p] * z[q] + NG[p + 1] * z[q + 1] + NG[p + 2] * z[q + 2]; cnt++; } }
  const v = patchVar(x + e, y + e, tp.s, tp.bh); if (!(v > 0)) return 0;
  return dot * (tp.s * tp.bh / cnt) / Math.sqrt(v);
}
export function nccAt(tp, x, y, st = 1) {
  prepTpl(tp);
  const w = tp.w, e = tp.e, z = tp.z; let dot = 0, cnt = 0;
  for (let j = e; j < w - e; j += st) { const r = ((y + j) * NW + x) * 3, t = j * w; for (let i = e; i < w - e; i += st) { const p = r + i * 3, q = (t + i) * 3; dot += NG[p] * z[q] + NG[p + 1] * z[q + 1] + NG[p + 2] * z[q + 2]; cnt++; } }
  const v = patchVar(x + e, y + e, tp.s); if (!(v > 0)) return 0;
  return dot * (tp.s * tp.s / cnt) / Math.sqrt(v);   // a coarse look (st > 1) reads every st-th pixel: scaled up to the full count
}
// Whole area, cheap: places every ~1/8 icon apart with every 3rd pixel of one frame; then the best few places exactly
// with all frames. Near the last place: a few pixels around it, exactly.
export function searchTpl(tpls, near = null, lastK = 0) {
  const w = tpls[0].w, mid = Math.floor(tpls.length / 2);
  // where: a few probe frames only (the frame matched last time and its neighbours, a fresh icon, one with digits on it)
  const ks = [...new Set([lastK, lastK - 1, lastK + 1, 0, mid])].filter((k) => k >= 0 && k < tpls.length);
  const exact = (x0, x1, y0, y1) => { let b = { s: -1, x: 0, y: 0, k: 0 }; for (let y = Math.max(0, y0); y <= Math.min(NH - w, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(NW - w, x1); x++) for (const k of ks) { const sc = nccAt(tpls[k], x, y); if (sc > b.s) b = { s: sc, x, y, k }; } return b; };
  // each place found is finished on its own: which moment of the buff (every recorded frame, at that spot only: the numbers and
  // the grey fill give the time), then which buff it is (the icon without the numbers, and its colour). The best of those wins,
  // so a look-alike in the next slot (the other potion) cannot win on shape alone.
  const finish = (b) => {
    if (b.s <= .5) return b;
    for (let k = 0; k < tpls.length; k++) { const sc = nccAt(tpls[k], b.x, b.y); if (sc > b.s) b = { ...b, s: sc, k }; }
    return { ...b, full: b.s, s: idAt(tpls[b.k], b.x, b.y, tpls[0]) };
  };
  if (near) return finish(exact(near.x - 2, near.x + 2, near.y - 2, near.y + 2));
  // coarse: the band (no numbers on it, from several moments, as the icon greys out) and the middle frame (numbers and all),
  // each keeping its own 4 best spots, then exactly around each spot
  const st = Math.max(2, Math.round(w / 8)), sub = w >= 24 ? 2 : 1, tops = [[], []], bands = bandProbes(tpls, lastK);
  for (let y = 0; y <= NH - w; y += st) for (let x = 0; x <= NW - w; x += st) { let b = -1; for (const tp of bands) b = Math.max(b, bandAt(tp, x, y, sub)); tops[0].push({ sc: b, x, y }); tops[1].push({ sc: nccAt(tpls[mid], x, y, sub), x, y }); }
  const seen = [], h = Math.ceil(st / 2); let best = { s: -1, x: 0, y: 0, k: 0 };
  for (const t of tops) { t.sort((a, b) => b.sc - a.sc); for (const c of t.slice(0, 4)) {
    const e = exact(c.x - h, c.x + h, c.y - h, c.y + h); if (seen.some((p) => Math.abs(p.x - e.x) < 3 && Math.abs(p.y - e.y) < 3)) continue; seen.push(e);
    const f = finish(e); if (f.s > best.s) best = f;
  } }
  return best;
}
// The rows where other buffs were seen (icons line up): x in coarse steps along each row, +-2 px up and down, then exact around the best.
function rowSearch(tpls, self) {
  const ys = [...new Set(Object.entries(known).filter(([j]) => +j !== self).map(([, p]) => p.y))]; if (!ys.length) return null;
  const bands = bandProbes(tpls, lastK[self] || 0), w = tpls[0].w, mid = tpls[Math.floor(tpls.length / 2)], st = Math.max(1, Math.round(w / 8)); const all = [];
  for (const y0 of ys) for (let y = Math.max(0, y0 - 2); y <= Math.min(NH - w, y0 + 2); y++) for (let x = 0; x <= NW - w; x += st) { let sc = nccAt(mid, x, y, 2); for (const tp of bands) sc = Math.max(sc, bandAt(tp, x, y, 2)); if (sc >= .5) all.push({ sc, x, y }); }
  // the best few slots (look-alikes score alike on shape), each finished, the best by which-buff score wins
  all.sort((a, b) => b.sc - a.sc); const picked = []; let best = null;
  for (const c of all) { if (picked.length >= 4) break; if (picked.some((p) => Math.abs(p.x - c.x) < w / 2)) continue; picked.push(c); const r = searchTpl(tpls, { x: c.x, y: c.y }); if (!best || r.s > best.s) best = r; }
  return best;
}
// Two buffs can look alike (same frame, similar sprite): a spot belongs to the buff that matches it best.
function takenByBetter(i, hit) {
  for (const [j, p] of Object.entries(pos)) if (+j !== i && p && Math.abs(p.x - hit.x) < 4 && Math.abs(p.y - hit.y) < 4 && (best[j] ?? 0) > hit.s) return true;
  return false;
}
export const MATCH = .8;
if (new URLSearchParams(location.search).has("debug")) /** @type {any} */ (window).__bw = { setColorMin: (v) => { COLOR_MIN = v; }, idAt, get NG() { return NG; }, get cd() { return lastColorDiff; }, nccAt, searchTpl, atSize, findSize, rowSearch, TPL, pos, known, best, get NW() { return NW; }, get NH() { return NH; }, preset: () => preset() };   // the countdown numbers look alike on every icon; the sprite behind them must match too
// The game may run at another size than when it was recorded (windowed vs full screen): the frames are resampled to the size
// the icon has now. That size is found by trying every size and kept per buff (b.tplW).
export const SCALED = {};
export function atSize(name, tpls, w) {
  const key = name + "@" + w; if (SCALED[key]) return SCALED[key];
  return SCALED[key] = tpls.map((tp) => {
    const g = new Float32Array(w * w * 3), m = new Uint8Array(w * w), k = tp.w / w;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      // box average over the source pixels (cleaner than nearest when shrinking)
      const x0 = Math.floor(i * k), x1 = Math.max(x0 + 1, Math.floor((i + 1) * k)), y0 = Math.floor(j * k), y1 = Math.max(y0 + 1, Math.floor((j + 1) * k));
      const sum = [0, 0, 0]; let n = 0, on = 0;
      for (let y = y0; y < y1 && y < tp.w; y++) for (let x = x0; x < x1 && x < tp.w; x++) { const q = (y * tp.w + x) * 3; sum[0] += tp.g[q]; sum[1] += tp.g[q + 1]; sum[2] += tp.g[q + 2]; on += tp.m[y * tp.w + x]; n++; }
      const o = (j * w + i) * 3; for (let c = 0; c < 3; c++) g[o + c] = n ? sum[c] / n : 0; m[j * w + i] = on * 2 > n ? 1 : 0;
    }
    return { ...tp, w, g, m };
  }).map((tp) => (digLearn(name, tp.g, w, tp.left, false), tp));
}
export const scan = {};   // per buff: the size search in progress { w, best }
export function findSize(b, tpls, all = false) {
  // sizes from 35% to 160% of the recorded icon (recorded on a bigger capture, e.g. 2560 wide, the icon is half its size at 1366x768)
  const w0 = tpls[0].w, maxW = Math.min(NW, NH, 96, Math.round(w0 * 1.6)), sc = scan[b.name] ??= { w: Math.max(8, Math.round(w0 * .35)), best: { s: -1, w: 0 } };
  for (let n = 0; n < (all ? 999 : 1) && sc.w <= maxW; n++, sc.w += 2) { const h = searchTpl(atSize(b.name, tpls, sc.w).slice(0, 1)); if (h.s > sc.best.s) sc.best = { s: h.s, w: sc.w }; }
  if (sc.w <= maxW) return null;   // not done yet
  const res = sc.best; delete scan[b.name];
  // the best size and its neighbours exactly
  for (const w of [res.w - 1, res.w + 1]) { if (w < 8) continue; const h = searchTpl(atSize(b.name, tpls, w).slice(0, 1)); if (h.s > res.s) { res.s = h.s; res.w = w; } }
  if (res.s >= MATCH) { b.tplW = res.w; b.tplVW = SW(); save(); } else sweepDone[b.name] = Date.now();
  return res;
}
// The buff icons change once a second, so most looks see the same picture: a sample of the area (every 7th value) is compared
// with the last look's, and when nothing moved the look is skipped (the statuses stay as they are). It still runs in full while
// recording, while a buff's icon size is being found, and at least once a second.
let lastSig = null, lastFull = 0;
export const perf = { looks: 0, skipped: 0, ms: 0, frames0: 0, at: performance.now() };
function unchanged() {
  const n = Math.floor(NG.length / 7), sig = lastSig && lastSig.length === n ? lastSig : new Float32Array(n);
  let same = lastSig === sig;
  for (let k = 0, p = 0; k < n; k++, p += 7) { const v = NG[p]; if (same && Math.abs(v - sig[k]) > 6) same = false; sig[k] = v; }
  lastSig = sig; return same;
}
let lastFrameSeen = -1;
export async function tick() {
  if (busy) return;
  const t0 = performance.now(); perf.looks++;
  // no new frame from the capture (Chrome sends one only when the window changes): nothing to read at all
  // no new picture for 6 s: the shared window is minimised, covered or the capture is stuck. The last picture says nothing about the buffs now (it would
  // keep a buff "up" at 100% for ever): nothing is judged until the window moves again, and the cards say so.
  if (useProc && !rec && t0 - frameAt > 6000) {
    if (!frozenShown) { set_frozenShown(true); banner("No new picture from the shared window (minimised, covered, or the share is stuck). Buffs are not judged until it updates; stop and share it again if this stays."); }
    preset().buffs.forEach((b, i) => { if (!b.off) setStatus(i, "grey", "no new picture from the game window"); });
    return;
  }
  if (frozenShown && useProc && t0 - frameAt <= 6000) { set_frozenShown(false); $("banner")?.classList.remove("on"); }
  if (useProc && !rec && frameCount === lastFrameSeen && t0 - lastFull < 1000) { perf.skipped++; return; }
  lastFrameSeen = frameCount;
  if ((rec && !takeArea(true)) || !takeNative()) { perf.looks--; return; }
  busy = true;
  if (!rec && unchanged() && t0 - lastFull < 1000 && preset().buffs.every((b) => b.off || b.tplW || !TPL[b.name] || Date.now() - (sweepDone[b.name] || 0) < 30000)) { perf.skipped++; busy = false; return; }
  lastFull = t0;
  // a map change fades the screen to black for a moment: every buff keeps its state, nothing is judged or learned meanwhile
  if (screenDark()) { const now = Date.now(); for (const k of Object.keys(was)) if (was[k]) seenAt[k] = now; for (const t of Object.values(TRK)) t.lastAt = now; lastDarkAt = now; perf.dark = (perf.dark || 0) + 1; busy = false; perf.ms += performance.now() - t0; return; }
  try {
    const buffs = preset().buffs;
    for (let i = 0; i < buffs.length; i++) try { checkBuff(buffs[i], i); } catch (e) { console.warn(e); setStatus(i, "grey", "error: " + e.message); }
    try { eliminate(buffs); } catch (e) { console.warn(e); }
    if (buffs.some((b, i) => !b.off && !was[i])) diagSnap();
  } catch (e) { console.warn(e); } finally { busy = false; perf.ms += performance.now() - t0; }
}
// Troubleshooting: while a buff is not found, the exact watched area (as matched) is saved to the hub every 15 s, one file
// that is overwritten (data/mwatch/recordings/_diag/area.png), with what each buff scored, to test the matching against.
let diagAt = 0;
function diagSnap() {
  if (Date.now() - diagAt < 15000 || !NW) return; diagAt = Date.now();
  postJson("/api/mwatch/frame", { session: "_diag", file: "area.png", png: nat.toDataURL("image/png") });
  const info = preset().buffs.map((b, i) => ({ name: b.name, tplW: b.tplW, rec: recW(b), best: best[i], pos: pos[i] || null, up: !!was[i] }));
  postJson("/api/appstate", { app: "mwatch-diag", key: "last", value: JSON.stringify({ at: new Date().toISOString(), NW, NH, vw: SW(), vh: SH(), info }) });
}
function checkBuff(b, i) {
  {
    {
      if (b.off) { setStatus(i, "grey", "off"); return; }
      if (rec && rec.i === i) { recordTick(b, i); return; }
      const raw = TPL[b.name];
      if (raw === undefined) { TPL[b.name] = null; loadTemplates(b).then((t) => { if (!t) TPL[b.name] = false; }); return; }
      if (!raw) { setStatus(i, "grey", raw === false ? "record it first" : "loading frames…"); return; }
      // the size the icons were recorded at is tried first (same game size = same icon size: no search); the full size search runs
      // only when that size is not found, and after a search that found nothing it rests 30 s (searching every size costs the most)
      if (b.tplW && (b.tplW > NW || b.tplW > NH)) { delete b.tplW; delete sweepDone[b.name]; }   // a size that cannot fit the area is wrong: find it again
      if (!b.tplW && !sizeTried[b.name]) { sizeTried[b.name] = Date.now(); if (raw[0].w <= NW && raw[0].w <= NH) b.tplW = raw[0].w; }
      if (!b.tplW && Date.now() - (sweepDone[b.name] || 0) < 30000) { setStatus(i, "grey", best[i] != null ? `not up · match ${Math.round(best[i] * 100)}%` : "not up"); return; }
      if (!b.tplW) { const r = findSize(b, raw); if (!r) { setStatus(i, "grey", `finding icon size… ${scan[b.name]?.w || ""} px`); return; } best[i] = r.s; if (!b.tplW) { setStatus(i, "grey", `not up · match ${Math.round(r.s * 100)}%`); return; } }
      const tpls = b.tplW ? atSize(b.name, raw, b.tplW) : raw;
      if (tpls[0].w > NW || tpls[0].w > NH) { setStatus(i, "grey", "watched area smaller than the icon"); return; }
      // where it is: near the spot it was last seen (fast), else the whole area at most every 1.5 s
      const near = pos[i] || known[i]; let hit = near ? searchTpl(tpls, near, lastK[i] || 0) : null;
      // not where it was: first along the row the other buffs sit in (a new buff pushes the others sideways), then the whole area
      if ((!hit || hit.s < MATCH) && !near) { const r = rowSearch(tpls, i); if (r && r.s >= MATCH) hit = r; }
      if (!hit || hit.s < MATCH) { if (Date.now() - (lastSearch[i] || 0) >= 200 || !near) { lastSearch[i] = Date.now(); const r = rowSearch(tpls, i); hit = r && r.s >= MATCH ? r : searchTpl(tpls); } }
      if (hit && hit.s >= MATCH && takenByBetter(i, hit)) hit = { ...hit, s: Math.min(hit.s, MATCH - .01) };
      if (hit) best[i] = hit.s;
      if (hit && hit.s >= MATCH) {
        pos[i] = known[i] = { x: hit.x, y: hit.y }; lastK[i] = hit.k; if (hit.s >= .9) learn(tpls[hit.k], hit.x, hit.y); if (b.tplW) rememberSize(b); seenAt[i] = Date.now(); if (!was[i]) upSince[i] = Date.now(); /** @type {any} */ (window).__lastSeen = Date.now();
        endAlert(i);
        const left = tpls[hit.k].left, rd = digRead(b, hit.x, hit.y, b.tplW);
        const t = rd || (left < 60 ? { secs: Math.max(1, Math.round(left)) } : { mins: Math.floor(left / 60) });
        if (t.secs != null && b.countAt && t.secs <= b.countAt && t.secs !== lastSec[i]) { lastSec[i] = t.secs; countdownStep(b, t.secs); }
        setStatus(i, "on", (t.secs != null ? `~${t.secs} s` : `~${t.mins} min`) + ` · ${Math.round(hit.s * 100)}%`);   // the time is an indication only: up or gone is decided by the icon
        was[i] = true;
        followSure(b, i, hit, tpls);
      } else if (followOn(b, i)) {
        // not matched by the recording, but followed by its own live picture (see "learning from the game")
      } else if (was[i] && Date.now() - (seenAt[i] || 0) >= GONE_MS) {
        setStatus(i, "gone", "recast"); lastSec[i] = null; was[i] = false; pos[i] = null;
        recast(b.name, i);
      } else if (!was[i]) setStatus(i, "grey", best[i] != null ? `not up · match ${Math.round(best[i] * 100)}%` : "not up");
      // long unseen at this size: the game size may have changed, look again
      if (!was[i] && b.tplW && !b.castW && !SIZES[sizeKey()] && Date.now() - (/** @type {any} */ (window).__lastSeen || 0) > 20000 && Date.now() - (lastSize[i] || 0) > 20000) { lastSize[i] = Date.now(); delete b.tplW; }
    }
  }
}
export const lastSize = {}, sizeTried = {}, sweepDone = {};

// ---- learning from the game, without help ----
// Every buff that is up is followed second by second, and a picture of it is kept each second. When the buff runs out, the
// time of each picture is known exactly (seconds before the end), so the pictures go to the buff's own live recording
// (data/mwatch/recordings/<date>_<buff>-live). Once that recording covers 80% of the buff, it replaces the old one: the
// buff is then matched by pictures from this very screen (its size, background, filter and colours).
//  - Found for sure (90%+), the recording gives the time; a buff the recording no longer fits is followed by its own last
//    live picture along the row (icons shift when another buff ends), and a missing buff takes the free slot that fits it best
//    (elimination).
//  - Error checks: a cycle seen from the cast gives the true length; a recast before the end (the icon turns fresh) drops the
//    old cycle; a loss when every buff vanishes at once (map change, loading screen, minimised) is not an end; a cycle whose
//    length differs more than 10% from the known one is dropped; a short glitch (under 3.5 s) is bridged.
export let shareAt = 0, lastDarkAt = 0, lumaBase = 0, darkSince = 0, darkAccepted = false;
// The game window's brightness against its usual level: under 55% of it, or near black, is a map change.
// The whole game window is measured (a 32x18 thumbnail), not the buff row: a row with few buffs is mostly black anyway.
const dthumb = document.createElement("canvas");
dthumb.width = 32; dthumb.height = 18;
export const tctx = dthumb.getContext("2d", { willReadFrequently: true });
function screenDark() {
  let sum = 0, n = 0;
  try { tctx.drawImage(SRC(), 0, 0, 32, 18); const d = tctx.getImageData(0, 0, 32, 18).data; for (let q = 0; q < d.length; q += 4) { sum += d[q] + d[q + 1] + d[q + 2]; n++; } } catch { return false; }
  const l = sum / n / 3; if (!lumaBase) { lumaBase = l; return l < 20; }
  const dark = l < 20 || l < lumaBase * .75;   /* recorded map changes: one look already at 25-50% while fading, black 0.3-0.5 s, back within 0.3 s */
  if (!dark) { darkSince = 0; darkAccepted = false; lumaBase = lumaBase * .98 + l * .02; return false; }   // the usual level follows slow changes (a darker map), not a sudden fade
  // a fade is over in about a second. A screen that stays dark (a dark map, a window over the game) is the new normal: judging goes on, or every buff would stay "up" for ever
  const now = Date.now(); if (darkAccepted) { lumaBase = Math.min(lumaBase, l * 1.34 + 1); return false; }
  if (!darkSince) darkSince = now;
  if (now - darkSince > (l < 20 ? 8000 : 2500)) { darkAccepted = true; lumaBase = l; return false; }
  return true;
}
export const TRK = {}, PEND = {};
export const set_lastColorDiff = (v) => { lastColorDiff = v; };
export const set_lastDarkAt = (v) => { lastDarkAt = v; };
export const set_shareAt = (v) => { shareAt = v; };

/**
 * What the buff reader sees (last-read.mjs records, kind "buff"): one per buff of the active preset, the icon's box in pixels of the whole
 * shared picture scaled to `frame` (the game size the watched area is read at), its match score and the seconds read under it.
 * frame defaults to the watched area's size mapped back to the whole window.
 */
export function buffReads(now = Date.now()) {
  const A = WATCHED, W = nativeW / A.w, H = nativeH / A.h, frame = nativeW ? { w: Math.round(W), h: Math.round(H) } : null;
  return presetNow().buffs.map((b, i) => {
    const p = posNow[i], s = Math.max(1, b.tplW || 0);
    return readRecord({ kind: "buff", rect: p && frame ? { x: A.x * W + p.x, y: A.y * H + p.y, w: s, h: s } : null, frame, value: { name: b.name, up: !!wasUp[i], secs: secsNow[i] ?? null },
      text: b.name, confidence: bestNow[i] ?? null, at: seenNow[i] || 0 }, now);
  });
}
