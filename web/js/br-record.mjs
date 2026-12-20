// Maple Watch reader: glyphs and recording (split from buff-reader.mjs).
import "./br-core.mjs";
import { html, nothing, fresh } from "/shared/js/view.mjs";
import { $, AREA, ICON, ICON_PX, SH, SRC, SW, banner, frameGrey, frameH, frameW, ncc, preset, save, setIconPx, soundSel, state, takeArea } from "./br-core.mjs";
import { NG, NH, NW, TPL, best, nat, was } from "./br-match.mjs";
import { lastDarkAt, lumaBase, tctx } from "./br-match2.mjs";
import { setStatus, statusOf } from "./br-digits.mjs";
import { drawBuffs } from "./br-ui.mjs";

// ---- what a buff icon looks like over its whole life ----
// A buff icon changes while it runs: the minutes left are drawn small in its bottom-right corner, in the last minute the seconds are drawn
// big over it, and it greys out. One picture cannot follow that, so each buff is RECORDED once, from cast until it is really gone:
// its look every second, at the spot where it sits. From those recordings:
//   - every look is a reference, so a grey icon or one with digits on it is still "up";
//   - the digits are learned as what they add to the icon (frame minus the fresh icon). That difference is the same on every icon, so one
//     recorded buff teaches the numbers for all the others (the glyph library), and no text recogniser is needed.
const LIB_KEY = "msc.buffWatch.glyphs.v2";   // v2: minutes are whole minutes left (floor); v1 had them one too high
// in chunks: spreading a whole full-resolution frame overflows the call stack
const b64 = (u) => { let t = ""; for (let k = 0; k < u.length; k += 8192) t += String.fromCharCode.apply(null, u.subarray(k, k + 8192)); return btoa(t); };
const pack = (f) => b64(Uint8Array.from(f, (v) => Math.max(0, Math.min(255, Math.round(v)))));
const unpack = (s) => Float32Array.from(atob(s), (c) => c.charCodeAt(0));
const packRes = (f) => pack(Float32Array.from(f, (v) => v / 2 + 128));          // differences run -255..255
const unpackRes = (s) => Float32Array.from(unpack(s), (v) => (v - 128) * 2);
let LIB = (() => { try { return JSON.parse(localStorage.getItem(LIB_KEY)) || { min: {}, sec: {} }; } catch { return { min: {}, sec: {} }; } })();
const saveLib = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(LIB)); } catch {} };
// add one example to a running average: { r: packed average difference, n: how many examples }
function learnGlyph(kind, value, res) {
  const cur = LIB[kind][value], n = cur?.n || 0, avg = cur ? unpackRes(cur.r) : new Float32Array(res.length);
  for (let i = 0; i < res.length; i++) avg[i] = (avg[i] * n + res[i]) / (n + 1);
  LIB[kind][value] = { r: packRes(avg), n: n + 1 };
}
// the time an icon shows: its difference from the fresh icon, against the learned digits (big seconds first, then the minutes corner)
// is this patch still the buff? any recorded look, the last look seen here, or the clean top-left part of the icon

// ---- recording one buff: press Record, then cast it ----
// Every second the spot is captured, also when it no longer looks like the buff (digits and greying change it), so nothing is cut short.
// It stops when you press Stop, after the set length, or (if set) a number of seconds after the icon is gone. Then every frame is shown
// for review: untick false ones, see gaps, and only the kept frames are learned.
export let rec = null, review = null;
// recording settings, kept in this browser: start key (empty = start at once), length in seconds, one picture every N ms, stop when gone
const REC_CFG_KEY = "msc.buffWatch.recCfg.v1";
// gone: stop that many seconds after the icon is gone (0 = record the full length)
export let recCfg = (() => { try { return { key: "", secs: 240, every: 1000, gone: 0, ...JSON.parse(localStorage.getItem(REC_CFG_KEY) || "{}") }; } catch { return { key: "", secs: 240, every: 1000, gone: 0 }; } })();
if (recCfg.gone == null || recCfg.autoStop !== undefined) { recCfg.gone = 0; delete recCfg.autoStop; }
// each buff keeps its own: hotkey, length, picture every, alert stop (recCfg is only the default for a buff without its own yet)
export const cfgOf = (b) => ({
  key: b?.hotkey ?? recCfg.key, secs: b?.recSecs ?? recCfg.secs, every: b?.recEvery ?? recCfg.every, stop: b?.alertStop ?? 0,
  // alerts: each can be on or off per buff; sound "none" = silent
  sound: b?.soundOn !== false, voice: b?.voiceOn ?? false, visual: b?.visualOn !== false,
  tone: b?.sound || soundSel.value || "chime", voiceName: b?.voiceName || "", pitch: b?.pitch ?? 1, rate: b?.rate ?? 1,
});
export const saveRecCfg = () => { try { localStorage.setItem(REC_CFG_KEY, JSON.stringify(recCfg)); } catch {} };
export let recTimer = null, armPoll = null, armBase = 0;
const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };
// ---- map-change recorder: 30 s of the watched area, 10 looks a second (brightness, dark or not, each buff's match and
// status), a picture 4 times a second; saved as data/buffwatch/recordings/<time>_mapchange ----
async function recordMapChanges() {
  const btn = $("recMap"); if (!NG) { btn.textContent = "Share the game first"; return; }
  const ses = `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}_mapchange`, log = [], t0 = Date.now(); let k = 0, saving = [];
  const c = document.createElement("canvas"), cx = c.getContext("2d");
  while (Date.now() - t0 < 30000) {
    const t = Date.now() - t0; btn.textContent = `Recording… ${Math.ceil((30000 - t) / 1000)} s (change maps now)`;
    let sum = 0, n = 0; try { tctx.drawImage(SRC(), 0, 0, 32, 18); const d = tctx.getImageData(0, 0, 32, 18).data; for (let q = 0; q < d.length; q += 4) { sum += d[q] + d[q + 1] + d[q + 2]; n++; } } catch {}
    const luma = Math.round(sum / Math.max(1, n) / 3);
    log.push({ t, luma, base: Math.round(lumaBase), darkAt: lastDarkAt ? lastDarkAt - t0 : null, buffs: preset().buffs.map((b, i) => ({ name: b.name, best: best[i] != null ? Math.round(best[i] * 100) : null, up: !!was[i], status: statusOf[i]?.text || "" })) });
    if (k++ % 4 === 0) { try { c.width = NW; c.height = NH; cx.drawImage(nat, 0, 0); saving.push(postJson("/api/buffwatch/frame", { session: ses, file: `f${String(t).padStart(6, "0")}_${(t / 1000).toFixed(1)}s.png`, png: c.toDataURL("image/png") })); } catch {} }
    await new Promise((r) => setTimeout(r, 100));
  }
  btn.textContent = "Saving…"; await Promise.all(saving); await postJson("/api/buffwatch/note", { session: ses, data: { started: new Date(t0).toISOString(), looks: log } });
  btn.textContent = "Saved: " + ses; setTimeout(() => { btn.textContent = "Record map changes (30 s)"; }, 8000);
}
$("recMap").addEventListener("click", recordMapChanges);
export async function postJson(url, body) { try { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.ok ? r.json() : null; } catch { return null; } }

// Record pressed: with a start key it waits (armed) for that key, from the page or, through MWatch, while the game has focus
export function armRecording(i) {
  const cfg = cfgOf(preset().buffs[i]);
  rec = { i, cfg, armed: true, pos: null, start: 0, frames: [], last: null, miss: 0, base: takeArea() ? frameGrey.slice() : null };   // the area before the cast
  if (!cfg.key) return beginRecording();
  setStatus(i, "grey", `press ${cfg.key}`); drawBuffs();
  banner(`${preset().buffs[i].name}: armed. Press ${cfg.key} (in the game with MWatch running, or here) when you cast it.`);
  postJson("/api/buffwatch/arm", { key: cfg.key, armed: true }).then((j) => { armBase = j?.press?.id ?? 0; });
  fetch("/api/buffwatch/arm").then((r) => r.json()).then((j) => { armBase = j.press?.id ?? armBase; }).catch(() => {});
  armPoll = true;   // presses arrive over the event stream
}
export function disarm() { armPoll = null; postJson("/api/buffwatch/arm", { key: "", armed: false }); }
document.addEventListener("keydown", (e) => {
  if (!rec?.armed || !rec.cfg.key || /** @type {any} */ (e.target).closest?.("input, select, textarea")) return;
  if (e.key.toUpperCase() === rec.cfg.key.toUpperCase() || e.code === rec.cfg.key) beginRecording();
});
export function beginRecording() {
  if (!rec) return;
  disarm();
  const b = preset().buffs[rec.i];
  Object.assign(rec, { armed: false, t0: Date.now(), start: 0, every: rec.cfg.every, session: `${stamp()}_${(b.name || "buff").replace(/[^A-Za-z0-9]+/g, "-")}` });
  b.session = rec.session; save();
  banner(`Recording ${b.name}: ${rec.cfg.secs} s, a picture every ${rec.cfg.every} ms`);
  clearInterval(recTimer); recTimer = setInterval(recCapture, rec.cfg.every); recCapture(); drawBuffs();
}
// one picture: find the icon first (it may take a moment to show up after the cast), then always the same spot
// The whole icon, whatever the game resolution: the area is pictured before the cast (rec.base); after it, the pixels that
// changed form a square-ish shape, and that shape (with its black outline) is the buff icon. It is saved at full resolution.
function changedBox(base) {
  const w = frameW, h = frameH, m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = Math.abs(frameGrey[i] - base[i]) > 28 ? 1 : 0;
  // the biggest connected group of changed pixels (8-neighbour flood fill)
  const seen = new Uint8Array(w * h); let best = null;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; const st = [s]; seen[s] = 1;
    while (st.length) {
      const q = st.pop(), x = q % w, y = (q / w) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const r = ny * w + nx; if (m[r] && !seen[r]) { seen[r] = 1; st.push(r); }
      }
    }
    if (!best || n > best.n) best = { n, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  if (!best || best.w < 8 || best.h < 8) return null;
  const ratio = best.w / best.h; if (ratio < 0.7 || ratio > 1.4) return null;   // icons are square-ish
  const s = Math.max(best.w, best.h) + 2;                                          // keep the outline
  return { x: Math.max(0, Math.round(best.x + best.w / 2 - s / 2)), y: Math.max(0, Math.round(best.y + best.h / 2 - s / 2)), s: Math.min(s, w, h) };
}
// a box of the scaled area -> the same box in the shared video, at full resolution
function nativeBox(b) {
  const vw = SW(), vh = SH(), k = ICON_PX / ICON;
  return { x: Math.round(AREA.x * vw + b.x * k), y: Math.round(AREA.y * vh + b.y * k), s: Math.max(1, Math.round(b.s * k)) };
}
function cropNative(b, scale = 1) {
  const n = nativeBox(b), one = document.createElement("canvas"); one.width = one.height = n.s;
  one.getContext("2d", { willReadFrequently: true }).drawImage(SRC(), n.x, n.y, n.s, n.s, 0, 0, n.s, n.s);
  clearEdges(one);
  if (scale === 1) return one;
  const c = document.createElement("canvas"); c.width = c.height = n.s * scale;
  const cx = c.getContext("2d"); cx.imageSmoothingEnabled = false; cx.drawImage(one, 0, 0, n.s * scale, n.s * scale); return c;
}
// The game background around the icon (its corners and any margin) changes all the time, so it is cut away:
// from the edges inwards, everything up to the icon's dark outline becomes transparent.
const OUTLINE_DARK = 60;
function edgeMask(grey, w, h) {
  const out = new Uint8Array(w * h), st = [];   // 1 = background
  const push = (x, y) => { const k = y * w + x; if (!out[k] && grey[k] >= OUTLINE_DARK) { out[k] = 1; st.push(k); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (st.length) { const k = st.pop(), x = k % w, y = (k / w) | 0; if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1); }
  // a mask that eats more than half the picture means no outline was found: keep everything
  let n = 0; for (const v of out) n += v; return n > w * h * .5 ? new Uint8Array(w * h) : out;
}
function clearEdges(c) {
  const cx = c.getContext("2d", { willReadFrequently: true }), im = cx.getImageData(0, 0, c.width, c.height), d = im.data;
  const g = new Float32Array(c.width * c.height); for (let i = 0; i < g.length; i++) g[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
  const m = edgeMask(g, c.width, c.height); for (let i = 0; i < m.length; i++) if (m[i]) d[i * 4 + 3] = 0;
  cx.putImageData(im, 0, 0);
}
// the same at matching size: 1 = part of the icon
const iconMask = (p) => Uint8Array.from(edgeMask(p, ICON, ICON), (v) => 1 - v);
const maskOf = (b) => b?.mask ? Uint8Array.from(atob(b.mask), (c) => c.charCodeAt(0)) : null;
// no Learn step: a buff that has its skill or item icon from the files is matched by that picture until it is recorded
export function refFromIcon(b) {
  const im = new Image(); im.crossOrigin = "anonymous";
  im.onload = () => { try { const c = document.createElement("canvas"); c.width = c.height = ICON; const cx = c.getContext("2d", { willReadFrequently: true }); cx.imageSmoothingEnabled = false; cx.drawImage(im, 0, 0, ICON, ICON);
    const d = cx.getImageData(0, 0, ICON, ICON).data; b.ref = Array.from({ length: ICON * ICON }, (_, k) => .3 * d[k * 4] + .59 * d[k * 4 + 1] + .11 * d[k * 4 + 2]); b.mask = btoa(String.fromCharCode(...Array.from({ length: ICON * ICON }, (_, k) => d[k * 4 + 3] > 128 ? 1 : 0))); save(); drawBuffs(); } catch {} };
  im.src = b.icon;
}
for (const p of state.presets) for (const b of p.buffs) if (!b.ref && b.icon) refFromIcon(b);
// buffs learned before the mask existed: work out the icon's outline now, and cut the background off its saved picture
// The item list has the Warrior and Speed Potion pictures the wrong way round (in the game Warrior Potion is the purple one,
// Speed Potion the red one): fixed here for the list and for buffs added before.
// The two potions' pictures were once swapped here because the web sources had their ids mixed up. The game's own files are right (Warrior 2002000 purple,
// Speed 2002004 red), so nothing is swapped any more; a buff saved with a swapped picture is repaired below once the game's list is loaded.
const ICON_SWAP = {};
export const fixIcon = (name, icon) => { const f = ICON_SWAP[name]; return f && icon && String(icon).includes(f[0] + ".png") ? String(icon).replace(f[0] + ".png", f[1] + ".png") : icon; };
const ownSrc = (icon) => (/^https?:\/\/(?:www\.)?(?:meowdb\.com|cdn\.meowdb\.com|maplestory\.io)\//.test(String(icon || "")) ? "/api/icon?src=" + encodeURIComponent(icon) : icon);   // old saved pictures go through the hub, which answers with the game extract
for (const p of state.presets) for (const b of p.buffs) {
  if (b.icon) { const f = ownSrc(fixIcon(b.name, b.icon)); if (f !== b.icon) { b.icon = f; save(); } }
  if (b.ref && !b.mask) b.mask = b64(Uint8Array.from(iconMask(Float32Array.from(b.ref))));
  if (b.full && !b.fullClean) { const im = new Image(); im.onload = () => { const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext("2d", { willReadFrequently: true }).drawImage(im, 0, 0); clearEdges(c); b.full = c.toDataURL("image/png"); b.fullClean = true; save(); drawBuffs(); }; im.src = b.full; }
}
// the icon box resampled to ICON x ICON grey, for learning and matching
function patchBox(b) {
  const p = new Float32Array(ICON * ICON), k = b.s / ICON;
  for (let j = 0; j < ICON; j++) for (let i = 0; i < ICON; i++) { const x = Math.min(frameW - 1, Math.floor(b.x + (i + .5) * k)), y = Math.min(frameH - 1, Math.floor(b.y + (j + .5) * k)); p[j * ICON + i] = frameGrey[y * frameW + x]; }
  return p;
}
function recCapture() {
  if (!rec || rec.armed || !takeArea()) return;
  const i = rec.i, now = Date.now(), secs = (now - rec.t0) / 1000;
  if (secs >= rec.cfg.secs) return stopRecording();
  if (!rec.base || rec.base.length !== frameGrey.length) rec.base = frameGrey.slice();
  const box = changedBox(rec.base);
  // the icon's place: the first square shape that appears; it may grow a little while it fades in
  if (box && (!rec.box || (Math.abs(box.x - rec.box.x) < rec.box.s / 2 && Math.abs(box.y - rec.box.y) < rec.box.s / 2 && box.s > rec.box.s && box.s < rec.box.s * 1.3))) { rec.box = box; if (!rec.start) rec.start = now; }
  if (!rec.box) { setStatus(i, "grey", `rec ${Math.round(secs)}/${rec.cfg.secs} s · waiting for the icon`); return; }
  const changed = !!box, k = rec.frames.length;
  const file = `f${String(k + 1).padStart(4, "0")}_${secs.toFixed(1)}s${changed ? "" : "_gone"}.png`;
  rec.frames.push({ t: now, p: patchBox(rec.box), img: cropNative(rec.box, 1).toDataURL("image/png"), match: changed, file });
  postJson("/api/buffwatch/frame", { session: rec.session, file, png: cropNative(rec.box, 4).toDataURL("image/png") });
  if (changed) rec.miss = 0; else rec.miss++;
  setStatus(i, "on", `rec ${Math.round(secs)}/${rec.cfg.secs} s · icon ${nativeBox(rec.box).s} px${changed ? "" : ` · gone ${rec.miss}`}`);
}
export function recordTick(b, i) { if (rec?.armed) setStatus(i, "grey", `press ${rec.cfg.key}`); }
// end the recording and open the review; trailing frames without the buff start unticked, all others ticked
export function stopRecording() {
  if (!rec) return;
  clearInterval(recTimer); recTimer = null; disarm();
  const r = rec; rec = null;
  if (r.armed || !r.frames.length) { drawBuffs(); banner("Recording stopped: no frames"); return; }
  let lastHit = -1; r.frames.forEach((f, k) => { if (f.match) lastHit = k; });
  r.frames.forEach((f, k) => { f.keep = k <= lastHit; });
  review = r; drawBuffs(); drawReview();
  banner(`${preset().buffs[r.i].name}: ${r.frames.length} frames captured. Check them, then Save.`);
}
export function drawReview() {
  const box = $("review"); if (!review) { if (box.open) box.close(); return; }
  if (!box.open) box.showModal();
  const b = preset().buffs[review.i], fr = review.frames, t0 = fr[0]?.t || 0;
  const step = review.every || 1000, kept = fr.filter((f) => f.keep && !f.deleted);
  const end = kept.length ? kept[kept.length - 1].t + step : 0, span = kept.length ? Math.round((end - kept[0].t) / 1000) : 0;
  let gaps = 0;
  $("reviewHead").textContent = `${b?.name || "Buff"}: ${fr.filter((f) => !f.deleted).length} frames, ${kept.length} kept, ${span} s from first to last kept`;
  // under each picture: its time in the recording and the time left it will be learned as (check it against the digits on the icon)
  const left = (f) => { if (!f.keep || !end) return ""; const s = (end - f.t) / 1000; return s > 60 ? `${Math.ceil(s / 60)} min` : `${Math.max(1, Math.ceil(s))} s left`; };
  let prevT = null;
  fresh(fr.map((f, k) => {
    if (f.deleted) return nothing;
    const gap = prevT != null ? Math.round((f.t - prevT) / step) - 1 : 0; prevT = f.t; if (gap > 0) gaps += gap;
    const at = ((f.t - t0) / 1000).toFixed(step < 1000 ? 1 : 0);
    return html`${gap > 0 ? html`<div class="rv-gap" title=${gap + " pictures not captured"}>${gap} missed</div>` : nothing}<label class=${"rv" + (f.keep ? "" : " off") + (f.match ? "" : " nomatch")} title=${(f.file || "") + (f.match ? "" : " · did not match the buff")}>
        <img src=${f.img} alt=${"Frame at " + at + " s"}><span>${at} s</span><b>${left(f)}</b>
        <input type="checkbox" data-rv=${k} ?checked=${!!f.keep} aria-label=${"Keep frame " + (k + 1)}></label>`;
  }), $("reviewGrid"));
  $("reviewGaps").textContent = (gaps ? `${gaps} pictures missed (shown as gaps)` : "No missed pictures") + (review.session ? ` · folder ${review.session}` : "");
}
export function saveReview() {
  const b = preset().buffs[review.i], fr = review.frames.filter((f) => f.keep && !f.deleted);
  if (fr.length < 2) { banner("Keep at least two frames"); return; }
  // the whole icon as recorded: its picture (outline included) becomes what the buff is recognised by, at its real size
  if (review.box) { const px = Math.round((review.box.s - 2) * ICON_PX / ICON); b.ref = Array.from(fr[0].p); b.full = fr[0].img; b.px = px; setIconPx(px); }
  b.mask = b64(Uint8Array.from(iconMask(fr[0].p))); b.fullClean = true;
  finishRecording(b, fr, fr[0].t, review.pos, review.every || 1000);
  delete TPL[b.name];
  review = null; drawReview();
}
// smart helpers for the review
export function rvTrim() { const fr = review.frames, a = fr.findIndex((f) => f.match && !f.deleted), z = fr.findLastIndex((f) => f.match && !f.deleted); fr.forEach((f, k) => { f.keep = k >= a && k <= z && a >= 0; }); }
export function rvRepeats() { let last = null; for (const f of review.frames) { if (f.deleted || !f.keep) continue; if (last && ncc(f.p, last.p) >= .995) f.keep = false; else last = f; } }
export function rvOddOnes() {
  // a kept frame that looks like neither neighbour (a flash, another icon sliding in) is unticked
  const fr = review.frames.filter((f) => f.keep && !f.deleted);
  for (let k = 1; k < fr.length - 1; k++) if (ncc(fr[k].p, fr[k - 1].p) < .5 && ncc(fr[k].p, fr[k + 1].p) < .5 && ncc(fr[k - 1].p, fr[k + 1].p) >= .5) fr[k].keep = false;
}
export async function rvSync() {
  if (!review.session) return;
  try {
    const j = await (await fetch(`/api/buffwatch/frames?session=${encodeURIComponent(review.session)}`)).json(), have = new Set(j.files || []);
    let n = 0; for (const f of review.frames) if (f.file && !have.has(f.file) && !f.deleted) { f.deleted = true; f.keep = false; n++; }
    banner(n ? `${n} frames were deleted in the folder and are left out` : "Folder and list match");
  } catch { banner("Could not read the folder"); }
}
function finishRecording(b, fr, start, posAt, step = 1000) {
  // every kept frame now knows how long was left
  const end = fr[fr.length - 1].t + step, total = (end - start) / 1000, base = fr[0].p, m = maskOf(b);
  const rec = { start, pos: posAt };
  for (const f of fr) {
    const left = (end - f.t) / 1000, res = Float32Array.from(f.p, (v, k) => (v - base[k]) * (m ? m[k] : 1));
    if (left >= 60) learnGlyph("min", Math.floor(left / 60), res); else learnGlyph("sec", Math.max(1, Math.round(left)), res);
  }
  saveLib();
  // looks to recognise it by: one every 15 s, and every second of the last minute
  b.looks = fr.filter((f) => (end - f.t) / 1000 <= 62 || Math.round((f.t - rec.start) / 1000) % 15 === 0).map((f) => pack(f.p));
  b.base = pack(base); b.duration = Math.round(total); b.pos = rec.pos;
  banner(`${b.name}: saved ${b.duration} s, ${b.looks.length} looks; digit library ${Object.keys(LIB.min).length} minute and ${Object.keys(LIB.sec).length} second glyphs`);
  save(); drawBuffs();
}

export const set_rec = (v) => { rec = v; };
export const set_review = (v) => { review = v; };
export const set_recCfg = (v) => { recCfg = v; };
