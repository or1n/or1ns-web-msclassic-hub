import { initShell } from "/shared/js/shell.mjs";
import { html, nothing, draw, fresh, sty } from "/shared/js/view.mjs";
import { adoptCss } from "/shared/js/css-sheet.mjs";
import { loadSkillBuild, skillBuildView, bindSkillBuild, fitLevels, buffSeconds, fmtSeconds as fmtS } from "/shared/js/skill-build.mjs";
import { enableCollapse, openSection } from "/shared/js/collapse.mjs";
import { shareBus } from "/hub/js/watch-bus.mjs";
import { workerUrl } from "/shared/js/worker-url.mjs";
import { prepare as prepareCountdown, readCountdown, cellsFromRgb, digitCells } from "/formulas/countdown.mjs";
import { gameLooks, entryOf, templatesOf, gameBank } from "/hub/js/game-looks.mjs";
import { isThisBuff } from "/formulas/buff-icons.mjs";
import { capUrl, capsReady } from "/hub/overlay-render.mjs";
enableCollapse();
initShell({ appId: "buffs", arrange: [{ at: "#watch-grid", block: ".card" }], defaultNav: "left", defaultShape: "soft", footer: { about: "Reads the buff icons in the top-right of your MapleStory window through screen sharing. Nothing is sent to the game." } });

const KEY = "msc.buffWatch.v5", OLD = "msc.buffWatch.v4", REPEAT_KEY = "msc.buffWatch.repeatMs", SOUND_KEY = "msc.buffWatch.sound";
const SOUNDS = {
  chime: [[880, 0, .18], [1320, .2, .25]],
  beep: [[660, 0, .12], [660, .18, .12], [660, .36, .12]],
  alarm: [[1000, 0, .2], [700, .22, .2], [1000, .44, .2], [700, .66, .2]],
  low: [[330, 0, .4]],
};
const TICK = [[1200, 0, .08]];           // one short tick per second of countdown
const LABEL = { chime: "Chime", beep: "Three beeps", alarm: "Alarm", low: "Low tone" };
// Where to look: the top-right corner of the shared window (fractions of its size).
// the part of the shared window that is watched (fractions of its width and height); set by dragging on the full view, kept in this browser
const AREA_KEY = "msc.buffWatch.area.v1", AREA_DEFAULT = { x: .80, y: 0, w: .20, h: .14 };
let AREA = (() => { try { const a = JSON.parse(localStorage.getItem(AREA_KEY)); return a && a.w > .01 && a.h > .01 ? a : { ...AREA_DEFAULT }; } catch { return { ...AREA_DEFAULT }; } })();
function setArea(a) {
  const c = (v) => Math.min(1, Math.max(0, v));
  AREA = { x: c(a.x), y: c(a.y), w: Math.max(.02, Math.min(1 - c(a.x), a.w)), h: Math.max(.02, Math.min(1 - c(a.y), a.h)) };
  try { localStorage.setItem(AREA_KEY, JSON.stringify(AREA)); } catch {}
  for (const k of ["areaX", "areaY", "areaW", "areaH"]) { const el = document.getElementById(k); if (el) /** @type {any} */ (el).value = Math.round(AREA[{ areaX: "x", areaY: "y", areaW: "w", areaH: "h" }[k]] * 1000) / 10; }
  if (typeof pos !== "undefined") { pos = {}; }   // icons are searched again inside the new area
  drawFull();
}
// the whole shared window, small, with the watched area drawn on it; drag on it to choose a new area
let dragFrom = null;
function drawFull() {
  const c = document.getElementById("full"); if (!c || typeof video === "undefined" || !SW() || !c.closest("details")?.open) return;
  const vw = SW(), vh = SH(); /** @type {any} */ (c).height = 140; /** @type {any} */ (c).width = Math.round(140 * vw / vh);
  const cx = /** @type {any} */ (c).getContext("2d"); cx.drawImage(SRC(), 0, 0, /** @type {any} */ (c).width, /** @type {any} */ (c).height);
  const a = dragFrom?.now || AREA;
  cx.strokeStyle = "#f0952e"; cx.lineWidth = 2; cx.setLineDash(dragFrom ? [5, 4] : []);
  cx.strokeRect(a.x * /** @type {any} */ (c).width, a.y * /** @type {any} */ (c).height, a.w * /** @type {any} */ (c).width, a.h * /** @type {any} */ (c).height);
}
const ICON = 24;          // a buff icon is matched as a 24x24 picture
const COUNT_CHOICES = [0, 10, 5, 4, 3, 2, 1];   // 0 = no countdown
const COUNT_DEFAULT = 5;

/** @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id);

// ---- saved presets (per browser) ----
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.presets) && s.presets.length) return s; } catch {}
  let old = null; try { old = JSON.parse(localStorage.getItem(OLD)); } catch {}
  const src = old?.presets?.[0]?.buffs ?? old?.buffs ?? [{ name: "Claw Booster" }, { name: "Haste" }, { name: "Warrior Potion" }];
  const p = { id: "p" + Date.now(), name: "Default", level: "", job: "", buffs: src.map((b) => ({ name: b.name, ref: b.ref || null, icon: b.icon || null, src: b.src || "manual", countAt: COUNT_DEFAULT })) };
  return { presets: [p], active: p.id };
}
let state = load();
// Settings are kept in this browser and also on the hub (small fields only): a browser that forgets its storage gets its hotkeys and buffs back.
let hubPrefT = 0;
const saveHub = () => { clearTimeout(hubPrefT); hubPrefT = /** @type {any} */ (setTimeout)(() => { try { postJson("/api/buffwatch/prefs", { presets: state.presets.map((p) => ({ name: p.name, buffs: p.buffs.map((b) => ({ name: b.name, hotkey: b.hotkey || "", off: !!b.off, duration: b.duration, countAt: b.countAt, src: b.src, gameId: b.gameId, lvl: b.lvl, durKey: b.durKey })) })) }); } catch { /* hub off */ } }, 2500); };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} saveHub(); };
const preset = () => state.presets.find((p) => p.id === state.active) || state.presets[0];
state.active = preset().id;

// ---- sounds and speech ----
const soundSel = $("sound");
fresh(Object.keys(SOUNDS).map((k) => html`<option value=${k}>${LABEL[k]}</option>`), soundSel);
try { soundSel.value = localStorage.getItem(SOUND_KEY) || "chime"; } catch {}
soundSel.addEventListener("change", () => { try { localStorage.setItem(SOUND_KEY, soundSel.value); } catch {} });
let ctx = null;
function play(notes) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = ctx.currentTime;
    for (const [freq, at, len] of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square"; o.frequency.value = freq;
      g.gain.setValueAtTime(.0001, t0 + at); g.gain.exponentialRampToValueAtTime(.25, t0 + at + .01); g.gain.exponentialRampToValueAtTime(.0001, t0 + at + len);
      o.connect(g).connect(ctx.destination); o.start(t0 + at); o.stop(t0 + at + len + .02);
    }
  } catch {}
}
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => { if (openSet.size) drawBuffs(); });
const playChosen = () => play(SOUNDS[soundSel.value] || SOUNDS.chime);
const playTone = (tone) => { if (tone !== "none") play(SOUNDS[tone] || SOUNDS.chime); };
/** @type {ReturnType<typeof setTimeout> | undefined} */
let bannerTimer;
function banner(text) { const b = $("banner"); b.textContent = text; b.classList.add("on"); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove("on"), 8000); }
const nags = {};
const nagFn = {}, stops = {};
function endAlert(i) { const had = i in nags || i in voices; clearInterval(nags[i]); delete nags[i]; clearTimeout(voices[i]); delete voices[i]; if (had) { try { speechSynthesis.cancel(); } catch {} clearAlert(preset().buffs[i]?.name || ""); } delete nagFn[i]; clearTimeout(stops[i]); delete stops[i]; }
function stopNags() { for (const k of Object.keys(nags)) endAlert(k); $("banner").classList.remove("on"); }
$("banner").addEventListener("click", stopNags);
$("test").addEventListener("click", () => { playChosen(); banner("Test: this is the recast sound"); });

// ---- the shared window: the top-right area, one frame a second, at its real size ----
const video = document.createElement("video"); video.muted = true; video.playsInline = true;
// Frames come straight from the capture track (MediaStreamTrackProcessor): unlike a hidden <video>, which Chrome stops updating
// while the tab is in the background, the track keeps delivering. The newest frame is kept, the older one closed at once,
// so only one frame is ever held. Without it (other browsers) the <video> is the source, as before.
var FR = null, frameCount = 0, useProc = false, frameAt = performance.now(), frozenShown = false;
async function readFrames(track) {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; FR?.close(); FR = value; frameCount++; frameAt = performance.now(); } }
  finally { FR?.close(); FR = null; useProc = false; }
}
function SRC() { return FR || video; }
function SW() { return FR ? FR.displayWidth : video.videoWidth; }
function SH() { return FR ? FR.displayHeight : video.videoHeight; }
const grab = document.createElement("canvas");
const gctx = grab.getContext("2d", { willReadFrequently: true });
const prev = $("preview"), pctx = prev.getContext("2d");
let stream = null, loop = null, frameGrey = null, frameW = 0, frameH = 0;

// Real icon size on screen (it grows with the game resolution). The area is scaled so one icon is always ICON pixels for matching.
const ICONPX_KEY = "msc.buffWatch.iconPx.v1";
let ICON_PX = Number(localStorage.getItem(ICONPX_KEY)) || ICON;
function setIconPx(px) {
  ICON_PX = Math.max(12, Math.min(96, Math.round(px))); try { localStorage.setItem(ICONPX_KEY, String(ICON_PX)); } catch {}
  const el = document.getElementById("iconPx"); if (el) /** @type {any} */ (el).value = ICON_PX;
  if (typeof pos !== "undefined") { pos = {}; }
}
// The game can run at any resolution (800x600 up to 3840x2160, windowed or full screen), so icon size is never assumed:
// when the learned icons are not found, every size from 16 to 72 px is tried and the best match wins (normalised
// cross-correlation compares the pattern of light and dark, so the exact pixels and brightness do not matter).
function takeArea(quiet = false) {
  const vw = SW(), vh = SH(); if (!vw || !vh) return false;
  const x0 = Math.round(AREA.x * vw), y0 = Math.round(AREA.y * vh), sw = Math.round(AREA.w * vw), sh = Math.round(AREA.h * vh);
  const k = ICON / ICON_PX, w = Math.max(ICON, Math.round(sw * k)), h = Math.max(ICON, Math.round(sh * k));
  grab.width = w; grab.height = h; gctx.drawImage(SRC(), x0, y0, sw, sh, 0, 0, w, h);
  const d = gctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = .3 * d[i * 4] + .59 * d[i * 4 + 1] + .11 * d[i * 4 + 2];
  frameGrey = g; frameW = w; frameH = h;
  if (quiet) return true;
  if (prev.width !== w || prev.height !== h) { prev.width = w; prev.height = h; }
  pctx.drawImage(grab, 0, 0);
  return true;
}
// From a point inside an icon, walk out to the dark outline on each side; returns its centre and size, or null if none is clear.
function outlineBox(cx, cy) {
  const dark = (x, y) => frameGrey[y * frameW + x] < 45, lim = ICON * 3;
  const walk = (dx, dy) => { for (let n = 2; n < lim; n++) { const x = cx + dx * n, y = cy + dy * n; if (x < 0 || y < 0 || x >= frameW || y >= frameH) return null; if (dark(x, y)) return n; } return null; };
  const l = walk(-1, 0), r = walk(1, 0), u = walk(0, -1), d = walk(0, 1);
  if (l == null || r == null || u == null || d == null) return null;
  const w = l + r + 1, h = u + d + 1; if (Math.abs(w - h) > Math.max(3, w * .2)) return null;
  return { cx: Math.round(cx + (r - l) / 2), cy: Math.round(cy + (d - u) / 2), size: Math.round((w + h) / 2) };
}
function patchAt(x, y) { const p = new Float32Array(ICON * ICON); for (let j = 0; j < ICON; j++) for (let i = 0; i < ICON; i++) p[j * ICON + i] = frameGrey[(y + j) * frameW + x + i]; return p; }
function ncc(a, b) {
  const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let num = 0, da = 0, db = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
// coarse-to-fine: every 3rd pixel first, then the best spot pixel by pixel (about 9x less work than a full scan)
// an icon that is not up is searched for at most every 3 s, not every second
const lastSearch = {};

// The seconds shown under a buff icon: the strip just below it, read by the browser's text recogniser (digits only).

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
let rec = null, review = null;
// recording settings, kept in this browser: start key (empty = start at once), length in seconds, one picture every N ms, stop when gone
const REC_CFG_KEY = "msc.buffWatch.recCfg.v1";
// gone: stop that many seconds after the icon is gone (0 = record the full length)
let recCfg = (() => { try { return { key: "", secs: 240, every: 1000, gone: 0, ...JSON.parse(localStorage.getItem(REC_CFG_KEY) || "{}") }; } catch { return { key: "", secs: 240, every: 1000, gone: 0 }; } })();
if (recCfg.gone == null || recCfg.autoStop !== undefined) { recCfg.gone = 0; delete recCfg.autoStop; }
// each buff keeps its own: hotkey, length, picture every, alert stop (recCfg is only the default for a buff without its own yet)
const cfgOf = (b) => ({
  key: b?.hotkey ?? recCfg.key, secs: b?.recSecs ?? recCfg.secs, every: b?.recEvery ?? recCfg.every, stop: b?.alertStop ?? 0,
  // alerts: each can be on or off per buff; sound "none" = silent
  sound: b?.soundOn !== false, voice: b?.voiceOn ?? false, visual: b?.visualOn !== false,
  tone: b?.sound || soundSel.value || "chime", voiceName: b?.voiceName || "", pitch: b?.pitch ?? 1, rate: b?.rate ?? 1,
});
const saveRecCfg = () => { try { localStorage.setItem(REC_CFG_KEY, JSON.stringify(recCfg)); } catch {} };
let recTimer = null, armPoll = null, armBase = 0;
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
async function postJson(url, body) { try { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.ok ? r.json() : null; } catch { return null; } }

// Record pressed: with a start key it waits (armed) for that key, from the page or, through MWatch, while the game has focus
function armRecording(i) {
  const cfg = cfgOf(preset().buffs[i]);
  rec = { i, cfg, armed: true, pos: null, start: 0, frames: [], last: null, miss: 0, base: takeArea() ? frameGrey.slice() : null };   // the area before the cast
  if (!cfg.key) return beginRecording();
  setStatus(i, "grey", `press ${cfg.key}`); drawBuffs();
  banner(`${preset().buffs[i].name}: armed. Press ${cfg.key} (in the game with MWatch running, or here) when you cast it.`);
  postJson("/api/buffwatch/arm", { key: cfg.key, armed: true }).then((j) => { armBase = j?.press?.id ?? 0; });
  fetch("/api/buffwatch/arm").then((r) => r.json()).then((j) => { armBase = j.press?.id ?? armBase; }).catch(() => {});
  armPoll = true;   // presses arrive over the event stream
}
function disarm() { armPoll = null; postJson("/api/buffwatch/arm", { key: "", armed: false }); }
document.addEventListener("keydown", (e) => {
  if (!rec?.armed || !rec.cfg.key || /** @type {any} */ (e.target).closest?.("input, select, textarea")) return;
  if (e.key.toUpperCase() === rec.cfg.key.toUpperCase() || e.code === rec.cfg.key) beginRecording();
});
function beginRecording() {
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
function refFromIcon(b) {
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
const fixIcon = (name, icon) => { const f = ICON_SWAP[name]; return f && icon && String(icon).includes(f[0] + ".png") ? String(icon).replace(f[0] + ".png", f[1] + ".png") : icon; };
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
function recordTick(b, i) { if (rec?.armed) setStatus(i, "grey", `press ${rec.cfg.key}`); }
// end the recording and open the review; trailing frames without the buff start unticked, all others ticked
function stopRecording() {
  if (!rec) return;
  clearInterval(recTimer); recTimer = null; disarm();
  const r = rec; rec = null;
  if (r.armed || !r.frames.length) { drawBuffs(); banner("Recording stopped: no frames"); return; }
  let lastHit = -1; r.frames.forEach((f, k) => { if (f.match) lastHit = k; });
  r.frames.forEach((f, k) => { f.keep = k <= lastHit; });
  review = r; drawBuffs(); drawReview();
  banner(`${preset().buffs[r.i].name}: ${r.frames.length} frames captured. Check them, then Save.`);
}
function drawReview() {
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
function saveReview() {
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
function rvTrim() { const fr = review.frames, a = fr.findIndex((f) => f.match && !f.deleted), z = fr.findLastIndex((f) => f.match && !f.deleted); fr.forEach((f, k) => { f.keep = k >= a && k <= z && a >= 0; }); }
function rvRepeats() { let last = null; for (const f of review.frames) { if (f.deleted || !f.keep) continue; if (last && ncc(f.p, last.p) >= .995) f.keep = false; else last = f; } }
function rvOddOnes() {
  // a kept frame that looks like neither neighbour (a flash, another icon sliding in) is unticked
  const fr = review.frames.filter((f) => f.keep && !f.deleted);
  for (let k = 1; k < fr.length - 1; k++) if (ncc(fr[k].p, fr[k - 1].p) < .5 && ncc(fr[k].p, fr[k + 1].p) < .5 && ncc(fr[k - 1].p, fr[k + 1].p) >= .5) fr[k].keep = false;
}
async function rvSync() {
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

// ---- monitoring: the icon is followed at its spot; gone only after 3 misses; the time comes from the learned digits ----
// gone: not seen for GONE_MS (long enough to ride out the blinking of the last seconds, short enough to alert at once)
const GONE_MS = 0, TICK_MS = 50;   // 20 looks a second, matching the capture; unchanged frames are skipped (see tick)
let seenAt = {}, best = {};
let was = {}, lastSec = {}, upSince = {}, pos = {};
let busy = false; const known = {}, lastK = {};   // last spot each buff was seen, kept after it is gone: a recast shows up there
// ---- full-resolution matching from the recordings ----
// Each buff is recognised by its own recorded frames (data/buffwatch/recordings/<session>), at the size they really are on
// screen, in half-resolution grey (fast, still ~32 px per icon). The best matching frame also says how much time is left.
let HALF = 1;   // the watched area is read at full resolution
const nat = document.createElement("canvas"), nctx = nat.getContext("2d", { willReadFrequently: true });
let NG = null, NW = 0, NH = 0;
function takeNative() {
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
async function sessionOf(b) {
  // the newest recording of the buff wins, also one followed from the game ("-live"): a skill levelled up lasts longer and shows
  // looks the older recording never had (Haste level 4: the 2-minute corner). A recording picked by hand (sessionPinned) stays.
  if (b.session && b.sessionPinned) return b.session;
  SESSIONS ??= await fetch("/api/buffwatch/sessions").then((r) => r.json()).then((j) => j.sessions || []).catch(() => []);
  const slug = (b.name || "").replace(/[^A-Za-z0-9]+/g, "-");
  const hit = SESSIONS.filter((x) => x.endsWith("_" + slug) || x.endsWith("_" + slug + "-live")).sort().pop() || b.session;
  if (hit && hit !== b.session) { b.session = hit; save(); } return hit || null;
}
/** @type {any} */ (window).__holdReload = () => !$("stop").disabled;   // while sharing, a hub update waits instead of ending the share
const TPL = {};   // per buff name: [{ t, left, w, g, m, src }]
// a buff with no recording is recognised from the game's own looks (frame, picture, shade 0..15); one with a recording keeps using it
async function gameTemplates(b) {
  const G = await gameLooks(), e = entryOf(G, b); if (!e) return null;
  if (b.gameId !== e.id) { b.gameId = e.id; save(); }
  const t = await templatesOf(G, e, b.liveDur || b.duration); if (t) { b.px = t[0].w; return TPL[b.name] = t; }
  return null;
}
async function loadTemplates(b) {
  const ses = await sessionOf(b); if (!ses) return gameTemplates(b);
  const files = (await fetch(`/api/buffwatch/frames?session=${encodeURIComponent(ses)}`).then((r) => r.json()).catch(() => ({}))).files || [];
  const timed = files.map((f) => ({ f, t: Number((f.match(/_(\d+(?:\.\d+)?)s/) || [])[1]) })).filter((x) => Number.isFinite(x.t) && !/_gone|_blink/.test(x.f));
  if (!timed.length) return gameTemplates(b);
  const t0 = timed[0].t, tEnd = timed[timed.length - 1].t + 1;
  // every 5 s, and every second of the last minute (the big seconds show then: one frame per number reads the time exactly)
  const pick = timed.filter((x, k) => k === 0 || tEnd - x.t <= 61 || Math.round(x.t - t0) % 5 === 0);
  const out = [], imgs = [];
  for (const x of pick) {
    const img = await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `/api/buffwatch/file?session=${encodeURIComponent(ses)}&file=${encodeURIComponent(x.f)}`; });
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
function patchVar(x0, y0, s, sh = s) {
  const W1 = NW + 1, a = (y0 * W1 + x0) * 3, b = (y0 * W1 + x0 + s) * 3, c = ((y0 + sh) * W1 + x0) * 3, d = ((y0 + sh) * W1 + x0 + s) * 3, n = s * sh;
  let v = 0;
  for (let k = 0; k < 3; k++) { const S = II[d + k] - II[b + k] - II[c + k] + II[a + k], SS = II2[d + k] - II2[b + k] - II2[c + k] + II2[a + k]; v += SS - S * S / n; }
  return v;
}
// A template is normalised once (each colour's mean taken off, then scaled to length 1), over its inner square: the outer 10% ring
// is left out, as it holds the slot border or the next icon (the blue pixels that held Claw Booster at 48%). A match is then one
// multiply-add per pixel and colour, divided by the screen square's contrast from the tables: the same correlation as before, about 3x faster.
function prepTpl(tp) {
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
function prepBand(tp) {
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
function bandProbes(tpls, lastK = 0) {
  const n = tpls.length; return [...new Set([lastK, 0, n >> 2, n >> 1, Math.floor(n * .85)])].filter((k) => k >= 0 && k < n).map((k) => tpls[k]);
}
// The icon without its countdown numbers (big seconds in the middle, small minutes bottom-left): what tells one buff from another.
const inDigits = (i, j, w) => (j >= w * .33 && j < w * .8 && i >= w * .1 && i < w * .9) || (j >= w * .62 && i < w * .38);
function idAt(tp, x, y, fresh = null) {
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
  const agree = strong >= 12 && mag > 150 ? dot / mag : 1; lastColorDiff = agree;
  return ab / Math.sqrt(aa * bb) - Math.max(0, .92 - agree) * 4;
}
let lastColorDiff = 1, COLOR_MIN = 45;   // only clearly coloured pixels (a potion's liquid, the green +), not a tinted slot background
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
function nccAt(tp, x, y, st = 1) {
  prepTpl(tp);
  const w = tp.w, e = tp.e, z = tp.z; let dot = 0, cnt = 0;
  for (let j = e; j < w - e; j += st) { const r = ((y + j) * NW + x) * 3, t = j * w; for (let i = e; i < w - e; i += st) { const p = r + i * 3, q = (t + i) * 3; dot += NG[p] * z[q] + NG[p + 1] * z[q + 1] + NG[p + 2] * z[q + 2]; cnt++; } }
  const v = patchVar(x + e, y + e, tp.s); if (!(v > 0)) return 0;
  return dot * (tp.s * tp.s / cnt) / Math.sqrt(v);   // a coarse look (st > 1) reads every st-th pixel: scaled up to the full count
}
// Whole area, cheap: places every ~1/8 icon apart with every 3rd pixel of one frame; then the best few places exactly
// with all frames. Near the last place: a few pixels around it, exactly.
function searchTpl(tpls, near = null, lastK = 0) {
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
const MATCH = .8;
if (new URLSearchParams(location.search).has("debug")) /** @type {any} */ (window).__bw = { setColorMin: (v) => { COLOR_MIN = v; }, idAt, get NG() { return NG; }, get cd() { return lastColorDiff; }, nccAt, searchTpl, atSize, findSize, rowSearch, TPL, pos, known, best, get NW() { return NW; }, get NH() { return NH; }, preset: () => preset() };   // the countdown numbers look alike on every icon; the sprite behind them must match too
// The game may run at another size than when it was recorded (windowed vs full screen): the frames are resampled to the size
// the icon has now. That size is found by trying every size and kept per buff (b.tplW).
const SCALED = {};
function atSize(name, tpls, w) {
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
const scan = {};   // per buff: the size search in progress { w, best }
function findSize(b, tpls, all = false) {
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
const perf = { looks: 0, skipped: 0, ms: 0, frames0: 0, at: performance.now() };
function unchanged() {
  const n = Math.floor(NG.length / 7), sig = lastSig && lastSig.length === n ? lastSig : new Float32Array(n);
  let same = lastSig === sig;
  for (let k = 0, p = 0; k < n; k++, p += 7) { const v = NG[p]; if (same && Math.abs(v - sig[k]) > 6) same = false; sig[k] = v; }
  lastSig = sig; return same;
}
let lastFrameSeen = -1;
async function tick() {
  if (busy) return;
  const t0 = performance.now(); perf.looks++;
  // no new frame from the capture (Chrome sends one only when the window changes): nothing to read at all
  // no new picture for 6 s: the shared window is minimised, covered or the capture is stuck. The last picture says nothing about the buffs now (it would
  // keep a buff "up" at 100% for ever): nothing is judged until the window moves again, and the cards say so.
  if (useProc && !rec && t0 - frameAt > 6000) {
    if (!frozenShown) { frozenShown = true; banner("No new picture from the shared window (minimised, covered, or the share is stuck). Buffs are not judged until it updates; stop and share it again if this stays."); }
    preset().buffs.forEach((b, i) => { if (!b.off) setStatus(i, "grey", "no new picture from the game window"); });
    return;
  }
  if (frozenShown && useProc && t0 - frameAt <= 6000) { frozenShown = false; $("banner")?.classList.remove("on"); }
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
// that is overwritten (data/buffwatch/recordings/_diag/area.png), with what each buff scored, to test the matching against.
let diagAt = 0;
function diagSnap() {
  if (Date.now() - diagAt < 15000 || !NW) return; diagAt = Date.now();
  postJson("/api/buffwatch/frame", { session: "_diag", file: "area.png", png: nat.toDataURL("image/png") });
  const info = preset().buffs.map((b, i) => ({ name: b.name, tplW: b.tplW, rec: recW(b), best: best[i], pos: pos[i] || null, up: !!was[i] }));
  postJson("/api/appstate", { app: "buff-watch-diag", key: "last", value: JSON.stringify({ at: new Date().toISOString(), NW, NH, vw: SW(), vh: SH(), info }) });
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
const lastSize = {}, sizeTried = {}, sweepDone = {};

// ---- learning from the game, without help ----
// Every buff that is up is followed second by second, and a picture of it is kept each second. When the buff runs out, the
// time of each picture is known exactly (seconds before the end), so the pictures go to the buff's own live recording
// (data/buffwatch/recordings/<date>_<buff>-live). Once that recording covers 80% of the buff, it replaces the old one: the
// buff is then matched by pictures from this very screen (its size, background, filter and colours).
//  - Found for sure (90%+), the recording gives the time; a buff the recording no longer fits is followed by its own last
//    live picture along the row (icons shift when another buff ends), and a missing buff takes the free slot that fits it best
//    (elimination).
//  - Error checks: a cycle seen from the cast gives the true length; a recast before the end (the icon turns fresh) drops the
//    old cycle; a loss when every buff vanishes at once (map change, loading screen, minimised) is not an end; a cycle whose
//    length differs more than 10% from the known one is dropped; a short glitch (under 3.5 s) is bridged.
let shareAt = 0, lastDarkAt = 0, lumaBase = 0, darkSince = 0, darkAccepted = false;
// The game window's brightness against its usual level: under 55% of it, or near black, is a map change.
// The whole game window is measured (a 32x18 thumbnail), not the buff row: a row with few buffs is mostly black anyway.
const dthumb = document.createElement("canvas"); dthumb.width = 32; dthumb.height = 18; const tctx = dthumb.getContext("2d", { willReadFrequently: true });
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
const TRK = {}, PEND = {};
// ---- the countdown digits: how far a buff is, read from the icon itself ----
// Over 1 minute the whole minutes left show small in the bottom-left box; from 59 to 5 s the seconds show big in the middle. Those
// glyphs are learned per icon size from every picture whose time is known: each buff's recording (kept for that buff only, as each
// recording is cut differently) and every cycle followed from the game, where the time of each picture is exact (seconds before the
// real end). Those go to the buff's own glyphs and to the shared glyphs of that icon size (the digits are drawn the same on every
// buff). Each look reads them (best glyph, one pixel of play each way), so the time comes from the numbers on the icon.
const DIG_KEY = "msc.buffWatch.digits.v1", DIGMEM = {};
let DIG = (() => { try { return JSON.parse(localStorage.getItem(DIG_KEY)) || {}; } catch { return {}; } })();
let digSaveT = 0; const saveDig = () => { clearTimeout(digSaveT); digSaveT = /** @type {any} */ (setTimeout)(() => { try { localStorage.setItem(DIG_KEY, JSON.stringify(DIG)); } catch {} }, 3000); };
const MINBOX = (w) => ({ x0: 1, y0: Math.round(w * .55), x1: Math.round(w * .5), y1: w - 1 });
const SECBOX = (w) => ({ x0: Math.round(w * .18), y0: Math.round(w * .22), x1: Math.round(w * .82), y1: Math.round(w * .78) });
function lumaBox(g, w, bx, dx = 0, dy = 0) {
  const out = [];
  for (let y = bx.y0 + dy; y < bx.y1 + dy; y++) for (let x = bx.x0 + dx; x < bx.x1 + dx; x++) { const yy = Math.max(0, Math.min(w - 1, y)), xx = Math.max(0, Math.min(w - 1, x)), q = (yy * w + xx) * 3; out.push((g[q] + g[q + 1] + g[q + 2]) / 3); }
  return out;
}
function digAdd(lib, kind, v, vals, keep = 199) {
  const L = lib[kind] ??= {}, cur = L[v], n = Math.min(cur?.n || 0, keep), a = cur && cur.a.length === vals.length ? cur.a : null;
  L[v] = { a: vals.map((x, k) => Math.round(((a ? a[k] : 0) * n + x) / (n + 1) * 10) / 10), n: a ? n + 1 : 1 };
}
// one picture with a known time left: into the buff's own glyphs and (from the game only) the shared ones of its size
function digLearn(name, g, w, left, shared) {
  const kind = left >= 60 ? "min" : left >= 5 ? "sec" : null; if (!kind) return;
  const v = kind === "min" ? Math.floor(left / 60) : Math.round(left), vals = lumaBox(g, w, kind === "min" ? MINBOX(w) : SECBOX(w));
  if (shared) { digAdd(DIG[name + "@" + w] ??= {}, kind, v, vals); digAdd(DIG["*@" + w] ??= {}, kind, v, vals); saveDig(); }
  else digAdd(DIGMEM[name + "@" + w] ??= {}, kind, v, vals);
}
const corr = (a, b) => { const n = a.length; let ma = 0, mb = 0; for (let k = 0; k < n; k++) { ma += a[k]; mb += b[k]; } ma /= n; mb /= n; let s = 0, da = 0, db = 0; for (let k = 0; k < n; k++) { const x = a[k] - ma, y = b[k] - mb; s += x * y; da += x * x; db += y * y; } return da && db ? s / Math.sqrt(da * db) : 0; };
function digBest(libs, kind, g, w) {
  const bx = kind === "min" ? MINBOX(w) : SECBOX(w), shifts = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) shifts.push(lumaBox(g, w, bx, dx, dy));
  const per = {}, bw = bx.x1 - bx.x0, bh = bx.y1 - bx.y0;
  // glyphs learned at another icon size are scaled to this one, so every number seen at any size helps (32 px and 34 px share them)
  const more = []; for (const [k, L] of Object.entries(DIG)) { const ow = Number(k.split("@")[1]); if (!ow || ow === w || !L?.[kind]) continue; const ob = kind === "min" ? MINBOX(ow) : SECBOX(ow), obw = ob.x1 - ob.x0, obh = ob.y1 - ob.y0, sc = {};
    for (const [v, e] of Object.entries(L[kind])) { if (e.n < 2 || e.a.length !== obw * obh) continue; const a = new Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) a[y * bw + x] = e.a[Math.min(obh - 1, Math.floor(y * obh / bh)) * obw + Math.min(obw - 1, Math.floor(x * obw / bw))]; sc[v] = { a, n: e.n }; }
    more.push({ [kind]: sc }); }
  libs = [...libs, ...more];
  for (const lib of libs) for (const [v, e] of Object.entries(lib?.[kind] || {})) { if (e.n < 2 || e.a.length !== shifts[0].length) continue; let s = -1; for (const sv of shifts) s = Math.max(s, corr(sv, e.a)); per[v] = Math.max(per[v] ?? -1, s); }
  const r = Object.entries(per).sort((a, b) => b[1] - a[1]); if (!r.length) return null;
  return { v: +r[0][0], s: r[0][1], gap: r[0][1] - (r[1]?.[1] ?? 0) };
}
// the time an icon at (x, y) shows: { secs } or { mins }, with how sure; null when the digits are not clear
const DIGC = {};   // the last read per buff: read at most twice a second
function digRead(b, x, y, w) {
  const c = DIGC[b.name], now = performance.now();
  if (c && now - c.at < 500 && c.x === x && c.y === y) return c.r;
  const r = digRead0(b, x, y, w); DIGC[b.name] = { at: now, x, y, r }; return r;
}
// Is the icon at this spot really this buff? Checked against the game's own pictures (frame, picture, shade), once a second per buff, with the
// countdown digits left out. It never decides whether a buff is found (its templates do that); it only ends a buff that is merely being followed
// (the spot it was last seen at) when another buff or an empty slot has clearly taken that spot for 3 looks in a row. Only for icons at the game's
// normal size (32 to 36 px); anything else, or a buff the game does not list, is not second-guessed. The digits never decide this.
let GL = null, BANK = null;
gameLooks().then(async (G) => { if (G) { BANK = await gameBank(G); GL = G; } }).catch(() => {});
const VER = {};
function iconIsBuff(b, x, y, w) {
  if (!GL || !BANK || w < 32 || w > 36 || !NG) return true;
  const c = VER[b.name] ??= { at: 0, bad: 0 }, now = performance.now(); if (now - c.at < 1000) return c.bad < 3;
  const e = entryOf(GL, b); if (!e) return true;
  const g = livePatch(x, y, w).g, off = (w - 32) >> 1, patch = new Float32Array(32 * 32 * 3);
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { const q = ((j + off) * w + i + off) * 3, o = (j * 32 + i) * 3; patch[o] = g[q]; patch[o + 1] = g[q + 1]; patch[o + 2] = g[q + 2]; }
  const ex = CDT ? digitCells(readCountdown(cellsFromRgb(patch), CDT), CDT) : null, ok = isThisBuff(patch, BANK, e.id, ex, 20, 95);   // only another buff fitting clearly better (or nothing fitting)
  c.at = now; c.bad = ok ? 0 : c.bad + 1; if (!ok) perf.rejected = (perf.rejected || 0) + 1;
  return c.bad < 3;                                                                                              // and only after 3 looks in a row, a second apart: never a flicker
}
// A browser with no hotkeys at all (its storage was cleared) gets the hub's copy: the hotkeys, and the buffs that were in the preset. Hotkeys set here are never overwritten.
gameLooks().then((G) => {
  if (!G) return; let fixed = 0;
  for (const p of state.presets) for (const b of p.buffs) {
    if (!/^(Warrior|Speed) Potion$/.test(b.name || "") || b.iconFix === 2) continue;
    const e = entryOf(G, b); if (!e) continue;
    b.icon = e.icon; b.gameId = e.id; b.iconFix = 2; fixed++;
    if (!b.looks?.length) { b.ref = null; b.mask = null; refFromIcon(b); }                       // matched by its picture only: made again from the right one
  }
  if (fixed) { save(); drawBuffs(); banner(`Fixed the picture of ${fixed} potion${fixed > 1 ? "s" : ""}: Warrior is purple, Speed is red, as in the game files.`); }
}).catch(() => {});
async function restoreFromHub() {
  const hp = (await fetch("/api/buffwatch/prefs").then((r) => (r.ok ? r.json() : null)).catch(() => null))?.presets?.[0], p = preset();
  if (!hp?.buffs?.some((b) => b.hotkey) || p.buffs.some((b) => b.hotkey)) return;
  const G = await gameLooks().catch(() => null); let added = 0, keys = 0;
  for (const h of hp.buffs) {
    const b = p.buffs.find((x) => x.name === h.name);
    if (b) { if (h.hotkey) { b.hotkey = h.hotkey; keys++; } for (const k of ["countAt", "lvl", "durKey", "gameId", "duration"]) if (b[k] == null && h[k] != null) b[k] = h[k]; continue; }
    const nb = { name: h.name, hotkey: h.hotkey || "", off: !!h.off, duration: h.duration, countAt: h.countAt ?? COUNT_DEFAULT, src: h.src || "manual", gameId: h.gameId, lvl: h.lvl, durKey: h.durKey, ref: null, icon: null };
    const e = entryOf(G, nb); if (e) { nb.icon = e.icon; nb.gameId = e.id; }
    p.buffs.push(nb); added++; keys += nb.hotkey ? 1 : 0; if (nb.icon) refFromIcon(nb);
  }
  save(); drawBuffs(); banner(`Restored from the hub: ${keys} hotkeys${added ? ` and ${added} buffs` : ""} (this browser had none).`);
}
restoreFromHub();
// The game's own countdown digits (data/game/countdown-digits.json, made from the recordings by tools/countdown): no recording by the player.
// They are read first; the glyphs learned on this PC below stay as the second way. Icons of 32 to 36 px (the game at its normal size).
let CDT = null;
fetch("/data/game/countdown-digits.json").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) CDT = prepareCountdown(j); }).catch(() => {});
function digReadGame(g, w) {
  if (!CDT || w < 32 || w > 36) return null;
  const off = Math.floor((w - 32) / 2), cells = new Array(1024);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const q = ((y + off) * w + x + off) * 3, r = g[q], gr = g[q + 1], bl = g[q + 2];
    cells[y * 32 + x] = { y: r > 150 && gr > 130 && bl < 140 && r - bl > 60 ? 1 : 0, d: (r + gr + bl) / 3 < 90 ? 1 : 0, w: r > 215 && gr > 215 && bl > 215 ? 1 : 0 };
  }
  const c = readCountdown(cells, CDT);
  return c.kind === "seconds" ? { secs: c.seconds, s: c.score } : c.kind === "minutes" ? { mins: c.minutes, s: c.score } : null;
}
// a hotkey shown as the game's own key picture (nearest neighbour, real game pixels), or the plain key name until the pictures are loaded
const capImg = (k) => { const n = k === " " ? "Space" : k, u = capUrl(n, 1); return u ? html`<img class="keycap" src=${u} alt=${n} title=${n}>` : html`<kbd>${n}</kbd>`; };
capsReady.then(() => { try { drawBuffs(); } catch { /* not drawn yet */ } });
function digRead0(b, x, y, w) {
  if (!NG || x < 0 || y < 0 || x + w > NW || y + w > NH) return null;
  const g = livePatch(x, y, w).g, libs = [DIG[b.name + "@" + w], DIGMEM[b.name + "@" + w], DIG["*@" + w]];
  const gm = digReadGame(g, w); if (gm) return gm;
  const sc = digBest(libs, "sec", g, w), mn = digBest(libs, "min", g, w);
  if (sc && sc.s >= .85 && sc.gap >= .01 && (!mn || sc.s >= mn.s)) return { secs: sc.v, s: sc.s };
  if (mn && mn.s >= .85 && mn.gap >= .02) return { mins: mn.v, s: mn.s };
  return null;
}
// the slot size all icons share on screen (the largest icon size known), so a saved picture never cuts an icon's edge
const slotW = () => Math.max(0, ...preset().buffs.map((o) => (o.off ? 0 : o.tplW || 0)));
const pitchOf = (w) => { const xs = Object.values(pos).filter(Boolean).map((p) => p.x).sort((a, b) => a - b); let d = 0; for (let k = 1; k < xs.length; k++) { const g = xs[k] - xs[k - 1]; if (g >= w * .8 && (!d || g < d)) d = g; } return d || w + 1; };
function livePatch(x, y, w) { const g = new Float32Array(w * w * 3); for (let j = 0; j < w; j++) { const r = ((y + j) * NW + x) * 3; g.set(NG.subarray(r, r + w * 3), j * w * 3); } return { f: "live", w, g, m: new Uint8Array(w * w).fill(1) }; }
function shot(x, y, w) {
  const S = Math.max(w, slotW()), sx = Math.max(0, Math.min(NW - S, Math.round(x - (S - w) / 2))), sy = Math.max(0, Math.min(NH - S, Math.round(y - (S - w) / 2)));
  const c = document.createElement("canvas"); c.width = c.height = S * 4; const cx = c.getContext("2d"); cx.imageSmoothingEnabled = false; cx.drawImage(nat, sx, sy, S, S, 0, 0, S * 4, S * 4); return { png: c.toDataURL("image/png"), S };
}
/* is the spot now a darker copy of the icon's last picture? Recorded map changes: the fade multiplies everything, icons
   included, by one factor (0.40-0.95 on the frames in between, error 0.013-0.022), so this holds on dark maps too; an ended
   buff leaves other content there (error 0.48-0.70) */
function fadedCopy(prev, x, y, w) {
  const c = livePatch(x, y, w).g, p = prev.g; let cp = 0, pp = 0; for (let q = 0; q < p.length; q++) { cp += c[q] * p[q]; pp += p[q] * p[q]; }
  if (!(pp > 0)) return false; const k = cp / pp; let e = 0, mean = 0; for (let q = 0; q < p.length; q++) { const d = c[q] - k * p[q]; e += d * d; mean += c[q]; } mean /= p.length;
  // a map change fades the icon to 40-95% of itself. A spot that is black or nearly black is NOT a faded icon (k near 0 fits every icon): that is an empty slot on a dark scene,
  // and holding it as "seen" kept a buff that was gone up for ever.
  return { faded: k >= .3 && k < .97 && mean > 8 && Math.sqrt(e / pp) < .06, err: Math.sqrt(e / pp), black: mean <= 8 };
}
function trkUpdate(t, x, y) {
  const now = Date.now(); t.pos = { x, y }; t.prev = livePatch(x, y, t.w); t.lastAt = now; t.miss = 0;
  if (now - t.lastShot >= 1000 && t.shots.length < 1300) { t.lastShot = now; const sh = shot(x, y, t.w); t.shots.push({ at: now, png: sh.png, S: sh.S, g: Uint8ClampedArray.from(t.prev.g) }); }
}
const freshAppear = (i) => shareAt && Date.now() - shareAt > 5000 && Date.now() - (seenAt[i] || 0) > 5000;
function trkStart(b, i, x, y, fresh) {
  const p = PEND[i];
  if (p && Date.now() - p.endAt < 3500) { delete PEND[i]; if (!fresh) { TRK[i] = p; trkUpdate(p, x, y); return p; } p.dropped = "recast"; }   // a glitch: the same cycle goes on
  const t = TRK[i] = { firstAt: Date.now(), fresh, w: b.tplW, shots: [], lastShot: 0, pos: { x, y } }; trkUpdate(t, x, y); return t;
}
function followSure(b, i, hit, tpls) {
  const left = tpls[hit.k].left, dur = b.liveDur || b.duration || 0, look = dur && left >= dur - 6;
  let t = TRK[i];
  if (t && t.w !== b.tplW) { delete TRK[i]; t = null; }
  if (t && look && Date.now() - t.firstAt > 15000) { delete TRK[i]; t = null; perf.recasts = (perf.recasts || 0) + 1; }   // recast early: the old cycle is not a full one
  if (!t) t = trkStart(b, i, hit.x, hit.y, freshAppear(i) || look); else trkUpdate(t, hit.x, hit.y);
  t.sureLeft = left; t.sureAt = Date.now();
}
function followOn(b, i) {
  const t = TRK[i]; if (!t || !NG || t.w !== b.tplW) return false;
  const now = Date.now(), w = t.w, pitch = pitchOf(w); let best = { s: -1 };
  for (let y = Math.max(0, t.pos.y - 2); y <= Math.min(NH - w, t.pos.y + 2); y++) for (let x = Math.max(0, t.pos.x - pitch - 3); x <= Math.min(NW - w, t.pos.x + pitch + 3); x++) {
    const sc = nccAt(t.prev, x, y); if (sc > best.s) best = { s: sc, x, y };
  }
  // the spot followed must still look like this buff (its icon without the numbers): following only its own last picture kept an
  // emptied spot "up" for a long time after the buff was gone or the watched area changed
  const raw = TPL[b.name], tp = raw && b.tplW ? atSize(b.name, raw, w) : null, idOk = (!tp || (best.s >= .85 && idAt(tp[Math.min(tp.length - 1, lastK[i] || 0)], best.x, best.y, tp[0]) >= MATCH * .85)) && iconIsBuff(b, best.x, best.y, w);
  if (best.s >= .85 && idOk && !Object.entries(pos).some(([j, p]) => +j !== i && p && Math.abs(p.x - best.x) < w / 2 && Math.abs(p.y - best.y) < w / 2)) {
    trkUpdate(t, best.x, best.y); pos[i] = { x: best.x, y: best.y }; seenAt[i] = now; if (!was[i]) upSince[i] = now; was[i] = true; /** @type {any} */ (window).__lastSeen = now; endAlert(i);
    const dur = b.liveDur || b.duration || 0, left = t.fresh && dur ? dur - (now - t.firstAt) / 1000 : t.sureAt ? t.sureLeft - (now - t.sureAt) / 1000 : null;
    const rd = digRead(b, best.x, best.y, w);
    if (rd) { setStatus(i, "on", (rd.secs != null ? `~${rd.secs} s` : `~${rd.mins} min`) + " · following"); return true; }
    setStatus(i, "on", (left == null ? "up" : left < 60 ? `~${Math.max(1, Math.round(left))} s` : `~${Math.floor(left / 60)} min`) + " · following");
    return true;
  }
  /* a fade over it: a map change, keep it as if seen. Otherwise gone at once after two looks in a row with other content there
     (screen not dark just now); the wait below stays for the last 15 s, when an icon blinks before its end */
  const fc = t.prev ? fadedCopy(t.prev, t.pos.x, t.pos.y, w) : null;
  if (fc && fc.faded) { perf.fadeHeld = (perf.fadeHeld || 0) + 1; t.lastAt = now; seenAt[i] = now; lastDarkAt = now; t.miss = 0; return true; }
  /* gone: one look when the spot is plainly something else (error over 0.3: the icon removed), two looks when it is only partly
     different (the cursor or a window over it); a blink near the end counts as gone too, it is time to recast anyway */
  // a black spot where the icon was is not a faded icon: the icon is blinking out (its last seconds) or gone, and a new one has to be cast. That is decided at the first black look, no waiting.
  t.miss = now - lastDarkAt > 600 ? (t.miss || 0) + (fc && (fc.black || fc.err > .3) ? 2 : 1) : 0;
  if (t.miss < 2) if (now - t.lastAt < 450) {   // a moment hidden (the blink at the end, something drawn over it): keep it, and keep its picture too
    if (now - t.lastShot >= 1000 && t.shots.length < 1300) { t.lastShot = now; const sh = shot(t.pos.x, t.pos.y, t.w); t.shots.push({ at: now, png: sh.png, S: sh.S, blink: true }); }
    return true;
  }
  delete TRK[i]; t.endAt = t.lastAt; t.others = Object.keys(was).filter((j) => +j !== i && was[j]).length; PEND[i] = t; setTimeout(() => finishCycle(b, i, t), 3600);
  return false;
}
async function finishCycle(b, i, t) {
  if (PEND[i] === t) delete PEND[i];
  if (t.dropped || t.shots.length < 10) return;
  // a screen change: the screen went dark, or other buffs that were up vanished at the same moment (a buff alone ending is just its end)
  if (Math.abs(lastDarkAt - t.endAt) < 1500 || (t.others > 0 && (/** @type {any} */ (window).__lastSeen || 0) < t.endAt + 1500)) { perf.dropped = (perf.dropped || 0) + 1; return; }   // every buff vanished at once: a screen change, not an end
  const end = Math.max(t.endAt, ...t.shots.map((sh) => sh.at)) + 500, seen = Math.round((end - t.firstAt) / 1000);
  let dur = b.liveDur || 0;
  if (!t.fresh && !dur) dur = b.duration || 0;   // not seen from the cast: the length known from its recording
  if (t.fresh) { if (dur && Math.abs(seen - dur) > dur * .1) { perf.dropped = (perf.dropped || 0) + 1; return; } dur = dur || seen; b.liveDur = dur; }
  if (!dur) return;   // the true length is learned from a cycle seen from its cast first
  const ses = b.liveSession ??= `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}_${(b.name || "").replace(/[^A-Za-z0-9]+/g, "-")}-live`;
  b.liveVW = SW(); save();
  for (const sh of t.shots) { const lf = (end - sh.at) / 1000; if (sh.g && lf < dur && Math.abs(lf - Math.round(lf)) < .4) digLearn(b.name, sh.g, t.w, Math.round(lf), true); }   // exact times: learn the digits
  t.shots = t.shots.filter((sh) => sh.S === t.shots[t.shots.length - 1].S);   // one picture size per recording
  b.liveW = t.shots[0]?.S || t.w; save();
  for (const sh of t.shots) { const since = Math.round(dur - (end - sh.at) / 1000); if (since < 0 || since >= dur) continue; await postJson("/api/buffwatch/frame", { session: ses, file: `f${String(since).padStart(4, "0")}_${since}.0s${sh.blink ? "_blink" : ""}.png`, png: sh.png }); }
  perf.cycles = (perf.cycles || 0) + 1;
  const have = ((await fetch(`/api/buffwatch/frames?session=${encodeURIComponent(ses)}`).then((r) => r.json()).catch(() => ({}))).files || []).length;
  b.liveCover = Math.round(have / dur * 100); save(); drawBuffs();
  if (have >= dur * .8 && b.session !== ses) {
    b.session = ses; b.duration = dur; b.recVW = SW(); delete TPL[b.name]; for (const k of Object.keys(SCALED)) if (k.startsWith(b.name + "@")) delete SCALED[k];
    b.tplW = b.liveW; save(); drawBuffs(); banner(`${b.name}: learned its own recording from the game (${dur} s, ${have} pictures)`);
  }
}
// The buff slots themselves: every buff sits in a square with a border (grey-blue, it greys with the buff), over whatever the map
// shows behind it. So a slot is found by its outline alone: a sharp change of brightness along all four sides of a square (the
// weakest side counts, so a stripe or a corner of the background is not a slot). Squares of the size most found win; that size is
// kept per capture size, so the icon size follows any scaling. No colour and no buff needs to be known.
const SLOTS = { at: 0, list: [], H: 0 }, SLOT_KEY = "msc.buffWatch.slotSize.v1";
let SLOTSZ = {}; try { SLOTSZ = JSON.parse(localStorage.getItem(SLOT_KEY)) || {}; } catch {}
function findSlots() {
  const L = new Float32Array(NW * NH); for (let k = 0; k < NW * NH; k++) L[k] = (NG[k * 3] + NG[k * 3 + 1] + NG[k * 3 + 2]) / 3;
  // edge strength across vertical lines (gx, between x-1 and x) and horizontal lines (gy), summed along each line
  const W1 = NW + 1, H1 = NH + 1, CX = new Float32Array(W1 * H1), CY = new Float32Array(W1 * H1);   // CX[x*H1+y]: gx summed down column x; CY[y*W1+x]: gy summed along row y
  for (let x = 1; x < NW; x++) for (let y = 0; y < NH; y++) CX[x * H1 + y + 1] = CX[x * H1 + y] + Math.abs(L[y * NW + x] - L[y * NW + x - 1]);
  for (let y = 1; y < NH; y++) for (let x = 0; x < NW; x++) CY[y * W1 + x + 1] = CY[y * W1 + x] + Math.abs(L[y * NW + x] - L[(y - 1) * NW + x]);
  const col = (x, y0, y1) => (x <= 0 || x >= NW ? 0 : CX[x * H1 + y1] - CX[x * H1 + y0]), row = (y, x0, x1) => (y <= 0 || y >= NH ? 0 : CY[y * W1 + x1] - CY[y * W1 + x0]);
  const known = SLOTSZ[sizeKey()], cands = [];
  const sMin = known ? known - 2 : 14, sMax = known ? known + 2 : Math.min(NH, 80);
  for (let s = sMin; s <= sMax; s++) for (let y = 0; y + s <= NH; y++) for (let x = 0; x + s <= NW; x++) {
    const m = s - 4, a = y + 2, c = x + 2;   // the middle of each side (corners are rounded)
    const sc = Math.min(col(x, a, a + m), col(x + s, a, a + m), row(y, c, c + m), row(y + s, c, c + m)) / m;
    if (sc >= 18) cands.push({ x, y, s, sc });
  }
  cands.sort((p, q) => q.sc * q.s - p.sc * p.s); const out = [];   // the whole outline counts: the slot beats the icon's own edges inside it
  for (const c of cands) { if (out.some((o) => Math.abs(o.x - c.x) < o.s * .7 && Math.abs(o.y - c.y) < o.s * .7)) continue; out.push(c); if (out.length >= 24) break; }
  if (!out.length) return { list: [], H: 0 };
  // the size most squares share is the slot size (each buff the same size); learned for this capture size
  const n = {}; for (const o of out) n[o.s] = (n[o.s] || 0) + o.sc; const H = +Object.entries(n).sort((p, q) => q[1] - p[1])[0][0];
  if (!known && out[0].sc >= 30) { SLOTSZ[sizeKey()] = H; try { localStorage.setItem(SLOT_KEY, JSON.stringify(SLOTSZ)); } catch {} }
  return { list: out.filter((o) => Math.abs(o.s - H) <= 2), H };
}
// A buff not found by its recording is looked for in each slot no found buff holds: every size near the slot size, centred on the
// slot. The best buff per slot takes it (65%+, each buff and slot once), and is then followed and learned from the game.
function eliminate(buffs) {
  if (Date.now() - SLOTS.at < 1000) return; SLOTS.at = Date.now();
  const f = findSlots(); SLOTS.list = f.list; SLOTS.H = f.H; if (!f.list.length) return;
  const free = f.list.filter((sl) => !Object.values(pos).some((p) => p && Math.abs(p.x - sl.x) < sl.s / 2 + 3 && Math.abs(p.y - sl.y) < sl.s / 2 + 3));
  const miss = buffs.map((b, i) => i).filter((i) => !buffs[i].off && !was[i] && !TRK[i] && Array.isArray(TPL[buffs[i].name]));
  if (!free.length || !miss.length) return;
  const pairs = [];
  for (const i of miss) { const b = buffs[i], raw = TPL[b.name];
    for (const sl of free) {
      const sizes = b.tplW ? [b.tplW] : Array.from({ length: 13 }, (_, k) => sl.s - 3 + k);
      for (const w of sizes) { if (w > NW || w > NH) continue; const tpls = atSize(b.name, raw, w), cx = Math.round(sl.x + (sl.s - w) / 2), cy = Math.round(sl.y + (sl.s - w) / 2);
        const r = searchTpl(tpls, { x: cx, y: cy }, lastK[i] || 0); if (r.s >= .65) pairs.push({ i, s: r.s, x: r.x, y: r.y, w, k: r.k, sl }); }
    } }
  pairs.sort((a, c) => c.s - a.s); const usedI = new Set(), usedS = new Set();
  for (const p of pairs) {
    if (usedI.has(p.i) || usedS.has(p.sl)) continue; usedI.add(p.i); usedS.add(p.sl);
    const b = buffs[p.i], now = Date.now(); if (b.tplW !== p.w) { b.tplW = p.w; b.tplVW = SW(); save(); }
    lastK[p.i] = p.k; trkStart(b, p.i, p.x, p.y, freshAppear(p.i)); pos[p.i] = known[p.i] = { x: p.x, y: p.y }; seenAt[p.i] = now; upSince[p.i] = now; was[p.i] = true; endAlert(p.i);
    const rd = digRead(b, p.x, p.y, p.w);
    setStatus(p.i, "on", (rd ? (rd.secs != null ? `${rd.secs} s` : `${rd.mins} min`) : "up") + ` · in its slot ${Math.round(p.s * 100)}%`);
  }
}
// Every buff icon is the same size on screen, and that size only depends on the game window size: one size per capture size,
// kept for good, so a known game size is recognised at once and the first buff found sets the size for all the others.
const SIZE_KEY = "msc.buffWatch.iconScale.v1"; let SIZES = {}; try { SIZES = JSON.parse(localStorage.getItem(SIZE_KEY)) || {}; } catch {}
const sizeKey = () => `${SW()}x${SH()}`;
// Each recording was cropped at its own size, so what all buffs share is the scale (icon on screen / icon in the recording).
// The first buff found (or one set up by clicking it) sets the scale.
const recW = (b) => TPL[b.name]?.[0]?.w || b.px || 0;
function useSize(k) { for (const b of preset().buffs) { const r = recW(b); if (!r) continue; b.tplW = b.recVW === SW() ? r : Math.max(8, Math.round(r * k));   // a recording learned from this screen is at its size already
    b.tplVW = SW(); delete scan[b.name]; delete sweepDone[b.name]; } }
function rememberSize(b) { const r = recW(b); if (!r || !b.tplW || b.recVW === SW()) return; const k = Math.round(b.tplW / r * 1000) / 1000; if (SIZES[sizeKey()] && !b.castW) return; SIZES[sizeKey()] = k; try { localStorage.setItem(SIZE_KEY, JSON.stringify(SIZES)); } catch {} for (const o of preset().buffs) if (o !== b && !o.castW && o.recVW !== SW()) { const ro = recW(o); if (ro) { o.tplW = Math.max(8, Math.round(ro * k)); o.tplVW = SW(); } } save(); }
// Setup per buff: cast it in the game, press "Casted", click its icon in the watched area. The icon's size and place are
// found around the click from the recorded frames, kept for the buff, and then watched all the time.
let pendingCast = null;
async function castPick(i) {
  const b = preset().buffs[i];
  if (!stream || !takeNative()) { banner("Share the MapleStory window first"); return; }
  if (!(await loadTemplates(b))) { banner(`${b.name}: no recording folder found`); return; }
  pendingCast = i; prev.scrollIntoView({ block: "center" }); banner(`${b.name}: click its icon in the watched area`);
}
function castAt(cx, cy) {
  const i = pendingCast; pendingCast = null; const b = preset().buffs[i], raw = TPL[b.name]; if (!raw || !takeNative()) return;
  let best = { s: -1 };
  const tryAt = (w, x0, x1, y0, y1, st) => { const tp = atSize(b.name, raw, w).slice(0, 3);
    for (let y = Math.max(0, y0); y <= Math.min(NH - w, y1); y += st) for (let x = Math.max(0, x0); x <= Math.min(NW - w, x1); x += st)
      for (let k = 0; k < tp.length; k++) { const sc = nccAt(tp[k], x, y); if (sc > best.s) best = { s: sc, w, x, y }; } };
  // every size, coarse places that cover the click; then the best size and its neighbours exactly
  const maxW = Math.min(NW, NH, 128); const coarse = [];
  for (let w = 10; w <= maxW; w++) { best = { s: -1 }; tryAt(w, cx - w, cx, cy - w, cy, Math.max(1, Math.round(w / 8))); coarse.push(best); }
  coarse.sort((a, c) => c.s - a.s); best = { s: -1 };
  for (const c of coarse.slice(0, 4)) { const d = Math.max(2, Math.round(c.w / 8)); tryAt(c.w, c.x - d, c.x + d, c.y - d, c.y + d, 1); }
  const k = prev.width / NW; pctx.strokeStyle = best.s >= MATCH ? "#3fb97a" : "#e5484d"; pctx.lineWidth = 2; pctx.strokeRect(best.x * k, best.y * k, best.w * k, best.w * k);
  if (best.s >= MATCH) { b.tplW = best.w; b.castW = true; pos[i] = { x: best.x, y: best.y }; save(); banner(`${b.name}: found, ${best.w} px, match ${Math.round(best.s * 100)}%. Watching it now.`); }
  else banner(`${b.name}: only ${Math.round(best.s * 100)}% there. Click the middle of the icon while the buff is up.`);
}
// "Test icon": search now, show the score and where it is, and the frames with what each one means (editable)
async function testIcon(i) {
  const b = preset().buffs[i];
  if (!stream || !takeNative()) { banner("Share the MapleStory window first"); return; }
  const raw = await loadTemplates(b); if (!raw) { banner(`${b.name}: no recording folder found`); return; }
  delete scan[b.name]; const fs = findSize(b, raw, true); if (fs.s >= MATCH) b.tplW = fs.w;
  const tpls = b.tplW ? atSize(b.name, raw, b.tplW) : raw;
  const h = searchTpl(tpls); best[i] = h.s; pos[i] = h.s >= MATCH ? { x: h.x, y: h.y } : null;
  const k = prev.width / NW; pctx.strokeStyle = h.s >= MATCH ? "#3fb97a" : "#e5484d"; pctx.lineWidth = 2; pctx.strokeRect(h.x * k, h.y * k, tpls[0].w * k, tpls[0].w * k);
  $("tplHead").textContent = `${b.name}: best match ${Math.round(h.s * 100)}% ${h.s >= MATCH ? "(found, box on the preview)" : "(not found: is it on screen?)"} · icon ${tpls[0].w / HALF} px now (recorded ${b.px} px) · folder ${b.session}`;
  fresh(tpls.map((tp, n) => html`<label class=${"rv" + (n === h.k && h.s >= MATCH ? "" : " off")}><img src=${tp.src} alt=""><span>${tp.f.replace(/^f\d+_/, "")}</span>
    <input type="number" min="0" step="1" value=${Math.round(tp.left)} data-tpl=${n} ${sty("width:4.5rem")} aria-label="Seconds left on this frame"> s left</label>`), $("tplGrid"));
  $("tplDlg").dataset.i = i; $("tplDlg").showModal();
}
const statusOf = {};
function setStatus(i, cls, text) {
  if (statusOf[i]?.text === text && statusOf[i]?.cls === cls) return;   // nothing new: no DOM write
  const el = document.querySelector(`[data-status="${i}"]`); if (el) { el.className = "status " + cls; el.textContent = text; }
  const before = statusOf[i]; statusOf[i] = { cls, text }; pushState(); renderPip();
  if (before && before.cls !== cls && !rec) traceFlip(i, before, statusOf[i]);
}
// Every up / not up / gone flip is saved with the watched-area picture (data/buffwatch/trace): what the page saw and thought, for finding a wrong flip afterwards.
let traceAt = 0;
function traceFlip(i, from, to) {
  const now = Date.now(); if (now - traceAt < 120 || !NG || !stream) return; traceAt = now;
  try { postJson("/api/buffwatch/trace", { buff: preset().buffs[i]?.name, from: `${from.cls} ${from.text}`, to: `${to.cls} ${to.text}`, png: nat.toDataURL("image/png"), note: `${NW}x${NH} ${(best[i] != null ? Math.round(best[i] * 100) : "-")}%` }); } catch { /* no picture */ }
}

// ---- Pop out: a small always-on-top window with every buff and its time (Document Picture-in-Picture) ----
// It is part of this page (same script, same capture), so it costs nothing extra; closing it changes nothing else.
let pip = null;
const PIP_CSS = `body{margin:0;font:600 13px/1.3 system-ui,"Segoe UI",sans-serif;background:#12161c;color:#e8edf3}
ul{list-style:none;margin:0;padding:6px}li{display:grid;grid-template-columns:24px 1fr auto;gap:8px;align-items:center;padding:4px 6px;border-radius:6px}
li+li{margin-top:2px}img{width:24px;height:24px;image-rendering:pixelated}b{font-variant-numeric:tabular-nums}
.on b{color:#5fd38d}.grey{opacity:.55}.gone{background:#7a2a2a;animation:f 1s steps(2) infinite}@keyframes f{50%{background:#a83a3a}}
p{margin:6px 10px;color:#9aa4b1;font-weight:400;font-size:11px}`;
async function popOut() {
  if (!("documentPictureInPicture" in window)) { banner("Pop out needs Chrome 116 or newer"); return; }
  if (pip) { pip.focus?.(); return; }
  pip = await documentPictureInPicture.requestWindow({ width: 260, height: Math.min(480, 40 + preset().buffs.length * 34) });
  adoptCss(PIP_CSS, pip.document, pip);
  pip.document.title = "Buffs";
  pip.document.body.addEventListener("click", stopNags);   // a click on it stops the recast sound, like the banner
  pip.addEventListener("pagehide", () => { pip = null; });
  renderPip();
}
function renderPip() {
  if (!pip) return;
  const p = preset();
  draw(html`<ul>${p.buffs.map((b, i) => b.off ? nothing : html`<li class=${statusOf[i]?.cls || "grey"}>${b.icon ? html`<img src=${b.icon} alt="">` : html`<span></span>`}<span>${b.name}</span><b>${statusOf[i]?.text || ""}</b></li>`)}</ul>${stream ? nothing : html`<p>Not watching: share the window in Maple Watch.</p>`}`, pip.document.body);
}
$("popout").addEventListener("click", popOut);

// ---- speed, once a second: what the capture delivers and what the watching costs ----
function showPerf() {
  const el = $("perf"); if (!el) return;
  if (!stream) { draw(nothing, el); return; }
  const now = performance.now(), secs = (now - perf.at) / 1000, fps = (frameCount - perf.frames0) / secs, full = perf.looks - perf.skipped;
  const all = {}; for (const L of Object.values(DIG)) { for (const v of Object.keys(L.min || {})) all["m" + v] = 1; for (const v of Object.keys(L.sec || {})) all["s" + v] = 1; }
  const d = DIG["*@" + (slotW() || 0)] || {}, miss = []; for (let v = 5; v <= 59; v++) if (!all["s" + v]) miss.push(v);
  const mins = Object.keys(all).filter((k) => k[0] === "m").map((k) => k.slice(1)).sort().join(", ") || "none";
  const row = (label, ...vals) => html`<div class="perf-row"><b>${label}</b><span>${vals.filter(Boolean).map((v, i) => html`${i ? html`<i> · </i>` : nothing}<span class="perf-v">${v}</span>`)}</span></div>`;
  draw(html`
    ${row("Capture", `${SW()}×${SH()}`, useProc ? `${fps.toFixed(1)} frames a second` : "read from the video (this browser cannot read the capture directly)", frozenShown ? "NO NEW PICTURE: not judging" : "")}
    ${row("Looks", `${(perf.looks / secs).toFixed(1)} a second`, `${perf.looks ? Math.round(perf.skipped / perf.looks * 100) : 0}% skipped (nothing changed)`, `${full ? (perf.ms / full).toFixed(1) : "0"} ms a look`)}
    ${row("Learning", `${perf.learned || 0} sure matches`, `${perf.cycles || 0} buff cycles recorded from the game`, perf.dropped ? `${perf.dropped} dropped (screen change or wrong length)` : "")}
    ${row("Digits here", `${Object.keys(d.min || {}).length} minute, ${Object.keys(d.sec || {}).length} second learned on this PC`)}
    ${row("All sizes", `minutes ${mins}`, `seconds still to see: ${miss.length ? miss.join(", ") : "none, full set"}`)}
    ${row("Game digits", CDT ? "seconds 5 to 59, minutes 1 to 9 (from the game files)" : "loading")}
    ${row("Guards", `${perf.dark || 0} dark looks (map change)`, `${perf.rejected || 0} icon checks that disagreed`, `${perf.fadeHeld || 0} faded copies held`)}`, el);
  Object.assign(perf, { looks: 0, skipped: 0, ms: 0, frames0: frameCount, at: now });
}

// ---- live link with the MWatch window (through the hub): state goes out on every change, commands come in ----
let pushPending = false, lastCmd = null;
const TAB_ID = Math.random().toString(36).slice(2);   // this tab, so the hub can tell two open Maple Watch tabs apart
function pushState() {
  if (pushPending) return; pushPending = true;
  setTimeout(() => {
    pushPending = false;
    const p = preset();
    const state = {
      tab: TAB_ID, preset: p.name, sharing: !!stream, count: $("count")?.textContent || "",
      buffs: p.buffs.map((b, i) => ({ i, name: b.name, hotkey: cfgOf(b).key, icon: b.icon && !String(b.icon).startsWith("data:") ? b.icon : "", learned: !!b.ref, duration: realDur(b), cls: statusOf[i]?.cls || "grey", status: statusOf[i]?.text || (b.ref ? "waiting" : "learn it first") })),
      rec: rec ? { i: rec.i, name: p.buffs[rec.i]?.name, armed: !!rec.armed, secs: rec.t0 ? Math.round((Date.now() - rec.t0) / 1000) : 0, frames: rec.frames.length, session: rec.session || "" } : null,
      review: review ? { name: p.buffs[review.i]?.name, frames: review.frames.length, kept: review.frames.filter((f) => f.keep && !f.deleted).length, session: review.session || "" } : null,
      cfg: (() => { const c = rec ? rec.cfg : cfgOf(p.buffs[0]); return { key: c.key, secs: c.secs, every: c.every, autoStop: false }; })(),
    };
    postJson("/api/buffwatch/state", state);
  }, 60);
}
// Chrome slows timers in background tabs to about once a minute, which stalled watching and the MWatch heartbeat.
// A worker's timer is not slowed, so it drives both.
const bgTimer = (() => {
  let w;
  try { w = new Worker(workerUrl("/hub/tick-worker.js")); }
  catch (e) {
    // no worker (blocked or unsupported): fall back to plain timers so the rest of the page still starts
    console.error("Background timer worker not started:", e);
    const t = {};
    return { every(fn, ms) { const id = setInterval(fn, ms); t[id] = 1; return id; }, stop(id) { clearInterval(id); delete t[id]; } };
  }
  const fns = {}; let n = 0; w.onmessage = (e) => fns[e.data]?.();
  return { every(fn, ms) { const id = ++n; fns[id] = fn; w.postMessage({ id, ms }); return id; }, stop(id) { if (id) { w.postMessage({ id, stop: true }); delete fns[id]; } } };
})();
bgTimer.every(pushState, 1000);
bgTimer.every(showPerf, 1000);   // heartbeat, so MWatch knows the page is open
// Is MWatch connected to the hub? Then hide "Open MWatch" and say so; the check and its last answer go to the console for troubleshooting.
const bwSeen = { ok: null, at: 0, err: "" };
async function checkMWatch() {
  try { const j = await (await fetch("/api/buffwatch/state", { cache: "no-store" })).json(); bwSeen.ok = (j.apps || 0) > 0; bwSeen.err = ""; }
  catch (e) { bwSeen.ok = null; bwSeen.err = String(e?.message || e); }
  bwSeen.at = Date.now(); /** @type {any} */ (window).__bwatcher = bwSeen;
  const el = $("bwStat"), btn = $("bwOpen"); if (!el) return;
  el.textContent = bwSeen.ok ? "MWatch: connected" : bwSeen.ok === false ? "MWatch: not running" : "MWatch: hub not reachable (" + bwSeen.err + ")";
  el.className = "note " + (bwSeen.ok ? "on" : "gone");
  if (btn) btn.hidden = !!bwSeen.ok;
}
bgTimer.every(checkMWatch, 5000); checkMWatch();
// commands and start-key presses arrive at once over Server-Sent Events (the browser reconnects by itself)
const events = new EventSource("/api/buffwatch/events?for=page");
events.addEventListener("command", (e) => runCommand(JSON.parse(e.data)));
events.addEventListener("press", (e) => { const p = JSON.parse(e.data); if (rec?.armed && p.id > armBase) beginRecording(); });
events.addEventListener("open", pushState);
function runCommand(c) {
  try {
    if (c.id === lastCmd) return; lastCmd = c.id;
    if (c.cmd === "stop" || c.cmd === "cancel") { stopRecording(); return; }
    if (c.cmd === "test") { recast("Test", -1); endAlert(-1); return; }
    if (c.cmd === "record" && c.i != null) {
      const b = preset().buffs[c.i];
      if (!b) return;
      if (!stream) { banner("Share the MapleStory window first"); return; }
      if (rec) { banner("Already recording"); return; }
      review = null; drawReview(); armRecording(c.i); drawBuffs();
    }
  } catch (err) { console.warn(err); }
}

// ---- countdown: one tick and one line on screen per second, from the trigger point down to 1 ----
function countdownStep(b, secs) {
  const c = cfgOf(b);
  if (c.sound) play(TICK);
  if (c.visual) postAlert(`${b.name} ${secs}`, b.name, b.full || b.icon || "", c.key);
}
// ---- recast: sound that repeats until the icon is back, banner, speech, overlay alert ----
// The sound repeats every "repeat" ms; the voice is said fully, then waits its own pause; the overlay stays on the game
// until the buff is up again. The buff's stop time ends all three.
const voices = {};
function sayThen(text, c, done) {
  if (!("speechSynthesis" in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.pitch = c.pitch; u.rate = c.rate; const v = speechSynthesis.getVoices().find((x) => x.name === c.voiceName); if (v) u.voice = v; u.onend = done; u.onerror = done; speechSynthesis.speak(u); } catch {}
}
function recast(name, i) {
  const text = `Recast ${name}`, b = preset().buffs[i], c = cfgOf(b);
  endAlert(i);
  const fire = () => { if (c.sound) playTone(c.tone); };
  nagFn[i] = fire; fire(); nags[i] = setInterval(fire, repeatMs);
  if (c.voice) { const loop = () => { if (!(i in nags)) return; voices[i] = setTimeout(() => { if (i in nags) sayThen(text, c, loop); }, voiceMs); }; voices[i] = 0; sayThen(text, c, loop); }
  if (c.visual) postAlert(text, name, b?.icon ? "/api/icon?src=" + encodeURIComponent(b.icon) : b?.full || "", c.key, true);   // the buff's own base picture, not a recorded frame
  if (c.stop > 0) stops[i] = setTimeout(() => endAlert(i), c.stop * 1000);
}
// The hub passes the alert to MWatch, with the buff's name, picture and hotkey for {buff}, {icon} and {key}. A failed post only means no overlay this time.
async function postAlert(text, buff = "", icon = "", key = "", hold = false) {
  try { await fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, buff, icon: icon && !icon.startsWith("data:") ? new URL(icon, location.href).href : icon, key, hold }) }); } catch {}
}
// the buff is up again (or its stop time came): the overlay goes away
function clearAlert(buff) { fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clear: true, buff }) }).catch(() => {}); }
let voiceMs = 1500;
try { voiceMs = Number(localStorage.getItem("msc.buffWatch.voiceMs")) || 1500; } catch {}
$("voiceMs").value = voiceMs;
$("voiceMs").addEventListener("change", (e) => { voiceMs = Math.max(0, Number(/** @type {any} */ (e.target).value) || 0); try { localStorage.setItem("msc.buffWatch.voiceMs", String(voiceMs)); } catch {} });

// ---- repeat delay: slider and millisecond box, kept in this browser ----
let repeatMs = 2500;
function setRepeat(ms) {
  const v = Math.min(10000, Math.max(250, Math.round((Number(ms) || 2500) / 50) * 50));
  repeatMs = v;
  $("rangeMs").value = v; $("repeatMs").value = v; $("repeatOut").textContent = (v / 1000).toFixed(2) + " s";
  try { localStorage.setItem(REPEAT_KEY, String(v)); } catch {}
  for (const k of Object.keys(nags)) { clearInterval(nags[k]); nags[k] = setInterval(nagFn[k] || playChosen, repeatMs); }
}
try { setRepeat(localStorage.getItem(REPEAT_KEY) || 2500); } catch { setRepeat(2500); }
$("rangeMs").addEventListener("input", (e) => setRepeat(/** @type {any} */ (e.target).value));
$("repeatMs").addEventListener("change", (e) => setRepeat(/** @type {any} */ (e.target).value));

// ---- the buff list of the active preset ----
const openSet = new Set();   // buffs whose settings row is open
const TONES = () => [["none", "No sound"], ...Object.keys(SOUNDS).map((k) => [k, LABEL[k]])];
function voiceOptions(sel) {
  const vs = "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
  return html`<option value="">System voice</option>${vs.map((v) => html`<option value=${v.name} ?selected=${v.name === sel}>${v.name}</option>`)}`;
}
// The build's skill for a buff, and whether the job line has it and the level reaches its job (SP > 0).
const skbSkill = (b) => SKB?.jobs.flatMap((j) => j.skills).find((x) => x.name === b.name) || null;
function unusable(b) {
  if (!SKB || b.src === "item" || !(b.durKey || durTable(b))) return "";
  const s = skbSkill(b); if (!s) return `${preset().job} does not have ${b.name}`;
  const sp = SKB.jobs.find((j) => j.job === s.job)?.sp; return sp === 0 ? `Level ${preset().level || "?"} has not reached ${s.job} yet` : "";
}
// The level: from the skill build when it sets it; a button to set it there when it does not; otherwise the old choice.
function lvlPart(b, i) {
  const t = durTable(b); if (!t) return nothing;
  const why = unusable(b); if (why) return html`<small class="muted">${why}</small>`;
  const s = SKB && skbSkill(b);
  if (s) { const lv = Number(preset().skills?.[s.name]) || 0; return lv ? html`<small class="muted" title="Set in the skill build above">Lv ${lv} (skill build)</small>` : html`<button type="button" class="btn btn--sm" data-setsk=${s.name} title=${"This character has no level in " + s.name + " yet"}>Set it for the character</button>`; }
  return html`<label class="lvl" title="Your skill level sets how long it lasts">Lv <select data-lvl=${i}>${t.map((d, k) => html`<option value=${k + 1} ?selected=${Number(b.lvl) === k + 1}>${k + 1} · ${fmtDur(d)}</option>`)}</select></label>`;
}
$("slots").addEventListener("click", (e) => {
  const b = /** @type {any} */ (e.target).closest?.("[data-setsk]"); if (!b) return;
  openSection($("cPreset")); openSection($("pskWrap"));
  const card = [...document.querySelectorAll("#pskills .skill-card")].find((c) => /** @type {any} */ (c).dataset.skill === b.dataset.setsk);
  if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("is-flash"); card.querySelector("input")?.focus(); setTimeout(() => card.classList.remove("is-flash"), 2000); }
});
function drawBuffs() {
  pushState();
  const buffs = preset().buffs;
  const st = (b, i) => statusOf[i] || { cls: "grey", text: b.off ? "off" : b.ref ? "waiting" : "learn it first" };
  const tg = (i, k, on, label, tip) => html`<button type="button" class="tg" data-tg=${k} data-i=${i} aria-pressed=${String(on)} title=${tip}>${label}</button>`;
  const ico = { target: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>`, film: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>`, stop: html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>`, folder: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`, trash: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`, gear: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>` };
  const card = (b, i) => { const c = cfgOf(b), s1 = st(b, i), pic = b.full || b.icon, why = unusable(b); return html`<div class=${"bcard" + (b.off ? " is-off" : "")}>
      <div class=${"bhead" + (why ? " is-unusable" : "")} title=${why || ""}>
        <label class="sw" title="Off: not checked and no alerts"><input type="checkbox" role="switch" data-on=${i} ?checked=${!b.off} aria-label=${"Watch " + b.name}><span></span></label>
        ${pic ? html`<img src=${pic} alt="">` : html`<span></span>`}
        <div><b title=${b.name}>${b.name}</b><small>${c.key ? html`${capImg(c.key)} · ` : "no hotkey · "}${b.duration ? fmtDur(b.duration) : "not recorded"}${b.known ? " (fixed)" : ""}</small>${lvlPart(b, i)}</div>
        <span class=${"status " + s1.cls} data-status=${i} title=${s1.text}>${s1.text}</span>
      </div>
      <div class="bmid">
        <div class="tgs">${tg(i, "soundOn", c.sound, "Sound", "Play the sound when the buff is gone")}${tg(i, "voiceOn", c.voice, "Voice", "Say it out loud")}${tg(i, "visualOn", c.visual, "Overlay", "Show the alert over the game (MWatch)")}</div>
        <div class="al2"><label title="Countdown before it runs out">Count <select data-count=${i}>${COUNT_CHOICES.map((v) => html`<option value=${v} ?selected=${Number(b.countAt ?? COUNT_DEFAULT) === v}>${v ? v + " s" : "off"}</option>`)}</select></label>
        <label title="The alert stops after this long (off: until the buff is back)">Stop <select data-f="alertStop" data-i=${i}>${[0, 10, 20, 30, 60, 120, 300].map((v) => html`<option value=${v} ?selected=${c.stop === v}>${v ? v + " s" : "never"}</option>`)}</select></label></div>
      </div>
      <div class="acts">
        <button type="button" class=${"iconbtn" + (rec?.i === i ? " primary" : "")} data-rec=${i} title=${rec?.i === i ? (rec.armed ? "Cancel" : "Stop recording") : "Record"} aria-label="Record">${rec?.i === i ? ico.stop : ico.film}</button>
        <button type="button" data-cast=${i} title="Cast this buff in the game, press this, then click its icon in the watched area">Casted</button>
        <button type="button" class="iconbtn" data-test=${i} title="Test icon: find it now, check its frames and what time each one means" aria-label="Test icon">${ico.target}</button>
        <button type="button" class="iconbtn" data-set=${i} aria-expanded=${String(openSet.has(i))} title="Hotkey, sound and voice" aria-label="Settings">${ico.gear}</button>
        <button type="button" class="iconbtn" data-folder=${i} title="Open the recording folder" aria-label="Open folder">${ico.folder}</button>
        <button type="button" class="iconbtn danger" data-del=${i} title=${"Remove " + b.name} aria-label=${"Remove " + b.name}>${ico.trash}</button>
      </div>${openSet.has(i) ? html`<div class="bset">
        <label>Hotkey <input data-hk=${i} readonly value=${c.key === " " ? "Space" : c.key || ""} placeholder="click, press key" title="Click, then press the key you cast it with. Backspace or Esc clears it."></label>
        <label>Sound <select data-f="sound" data-i=${i}>${TONES().map(([k, l]) => html`<option value=${k} ?selected=${c.tone === k}>${l}</option>`)}</select></label>
        <label>Voice <select data-f="voiceName" data-i=${i}>${voiceOptions(c.voiceName)}</select></label>
        <label>Pitch <input type="range" data-f="pitch" data-i=${i} min="0.5" max="2" step="0.1" value=${c.pitch}></label>
        <label>Speed <input type="range" data-f="rate" data-i=${i} min="0.5" max="2" step="0.1" value=${c.rate}></label>
        <button type="button" data-try=${i}>Test alert</button>
      </div>` : nothing}</div>`; };
  fresh(buffs.length ? html`<div class="bgrid">${buffs.map(card)}</div>` : html`<p class="note">No buffs yet. Open "Add buffs" below.</p>`, $("slots"));
}
function drawPresets() {
  fresh(state.presets.map((p) => html`<option value=${p.id} ?selected=${p.id === state.active}>${p.name}</option>`), $("preset"));
  const p = preset();
  $("pname").value = p.name; $("plevel").value = p.level ?? ""; $("pjob").value = p.job ?? ""; queueMicrotask(drawSkills);
  $("pdel").disabled = state.presets.length < 2;
}
function drawAll() { drawPresets(); drawBuffs(); drawCands(); }
function resetWatch() { was = {}; lastSec = {}; upSince = {}; pos = {}; clearInterval(recTimer); if (armPoll) disarm(); rec = null; stopNags(); $("count").textContent = ""; }

$("preset").addEventListener("change", (e) => { state.active = /** @type {any} */ (e.target).value; resetWatch(); save(); drawAll(); });
$("pnew").addEventListener("click", () => {
  const p = { id: "p" + Date.now(), name: "Preset " + (state.presets.length + 1), level: "", job: "", buffs: [] };
  state.presets.push(p); state.active = p.id; resetWatch(); save(); drawAll(); $("pname").focus();
});
$("pdel").addEventListener("click", () => {
  if (state.presets.length < 2) return;
  state.presets = state.presets.filter((p) => p.id !== state.active); state.active = state.presets[0].id; resetWatch(); save(); drawAll();
});
$("pname").addEventListener("change", (e) => { preset().name = /** @type {any} */ (e.target).value.trim() || preset().name; save(); drawPresets(); });
$("plevel").addEventListener("change", (e) => { preset().level = /** @type {any} */ (e.target).value; save(); drawSkills(); });
$("pjob").addEventListener("change", (e) => { preset().job = /** @type {any} */ (e.target).value; save(); $("pjobf").dataset.kind = ""; drawSkills(); });
const ALL_JOBS = await fetch("/api/job-names").then((r) => r.json()).then((j) => j.jobs).catch(() => []);   // the hub's list (parked 3rd jobs left out)
fresh(html`<option value="">Pick the job…</option>${ALL_JOBS.map((j) => html`<option>${j}</option>`)}`, $("pjob"));
// The character's skills: the same table as the Sin Builder (shared/js/skill-build.mjs, hub /api/skill-build).
let SKB = null, skbBound = null;
async function drawSkills() {
  const p = preset(), host = $("pskills");
  if (!p.job) { SKB = null; fresh(html`<p class="note">Pick the job and level to set the skills; then only its buffs are offered, with their length at your level.</p>`, host); $("pskNote").textContent = ""; drawCands(); return; }
  try { SKB = await loadSkillBuild(p.job, p.level || 1); } catch (e) { fresh(html`<p class="note">The skills did not load from the hub (${e.message}).</p>`, host); return; }
  p.skills = fitLevels(SKB, p.skills || {});
  fresh(skillBuildView(SKB, p.skills, { only: (s) => true }), host);
  $("pskNote").textContent = SKB.line.join(" → ") + (p.level ? ` · level ${p.level}` : "");
  if (skbBound !== host) { skbBound = host; bindSkillBuild(host, { get jobs() { return SKB.jobs; } }, () => preset().skills, (lv) => { preset().skills = lv; syncBuffLevels(); save(); drawSkills(); }); }
  syncBuffLevels(); drawCands();
}
// a skill buff in the preset takes its level, and so its length, from the skill build
function syncBuffLevels() {
  if (!SKB) return; const p = preset(); let ch = false;
  for (const b of p.buffs) { const s = SKB.jobs.flatMap((j) => j.skills).find((x) => x.name === b.name && x.durations); if (!s) continue; const lv = Number(p.skills?.[s.name]) || 0; if (lv && b.lvl !== lv) { b.durKey = b.durKey || s.durKey; b.lvl = lv; b.duration = buffSeconds(s, lv); b.liveDur = b.duration; ch = true; } }
  if (ch) { save(); drawBuffs(); }
}

let pendingLearn = null;
$("slots").addEventListener("change", (e) => {
  const on = /** @type {any} */ (e.target).dataset.on;
  if (on != null) { const b = preset().buffs[on]; b.off = !/** @type {any} */ (e.target).checked; save(); endAlert(on); was[on] = false; pos[on] = null; drawBuffs(); return; }
  const f = /** @type {any} */ (e.target).dataset.f;
  if (f) { const b = preset().buffs[/** @type {any} */ (e.target).dataset.i]; b[f] = /** @type {any} */ (e.target).type === "range" || f === "alertStop" ? Number(/** @type {any} */ (e.target).value) : /** @type {any} */ (e.target).value; save(); drawBuffs(); return; }
  const lv = /** @type {any} */ (e.target).dataset.lvl;
  if (lv != null) { const b = preset().buffs[lv], t = durTable(b); b.lvl = Number(/** @type {any} */ (e.target).value); if (t) { b.duration = t[b.lvl - 1]; b.liveDur = b.duration; } if (SKB) { const p = preset(); p.skills = { ...(p.skills || {}), [b.name]: b.lvl }; } save(); resetWatch(); drawBuffs(); if (SKB) drawSkills(); return; }
  const i = /** @type {any} */ (e.target).dataset.count; if (i == null) return;
  preset().buffs[i].countAt = Number(/** @type {any} */ (e.target).value); save();
});
$("slots").addEventListener("input", (e) => {
  if (/** @type {any} */ (e.target).dataset.f === "alertStop") { const v = Number(/** @type {any} */ (e.target).value); e.target.nextElementSibling.textContent = v ? v + " s" : "off (until it is back)"; }
});
$("slots").addEventListener("keydown", (e) => {
  const i = /** @type {any} */ (e.target).dataset.hk; if (i == null || e.key === "Tab") return;
  e.preventDefault(); const b = preset().buffs[i];
  b.hotkey = e.key === "Escape" || e.key === "Backspace" ? "" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  save(); drawBuffs(); /** @type {any} */ (document).querySelector(`[data-hk="${i}"]`)?.focus();
});
$("slots").addEventListener("click", (e) => {
  const t = /** @type {any} */ (e.target).closest("[data-tg]");
  if (t) { const b = preset().buffs[t.dataset.i], k = t.dataset.tg; b[k] = !(cfgOf(b)[{ soundOn: "sound", voiceOn: "voice", visualOn: "visual" }[k]]); save(); drawBuffs(); return; }
  const g = /** @type {any} */ (e.target).closest("[data-set]");
  if (g) { const i = Number(g.dataset.set); openSet.has(i) ? openSet.delete(i) : openSet.add(i); drawBuffs(); return; }
  const fo = /** @type {any} */ (e.target).closest("[data-folder]");
  if (fo) { sessionOf(preset().buffs[fo.dataset.folder]).then((ses) => postJson("/api/buffwatch/open", { session: ses || "" })); return; }
  const ca = /** @type {any} */ (e.target).closest("[data-cast]"); if (ca) { castPick(Number(ca.dataset.cast)); return; }
  const te = /** @type {any} */ (e.target).closest("[data-test]"); if (te) { testIcon(Number(te.dataset.test)); return; }
  const tr = /** @type {any} */ (e.target).closest("[data-try]");
  if (tr) { const i = Number(tr.dataset.try), b = preset().buffs[i]; recast(b.name, i); setTimeout(() => endAlert(i), 4000); return; }
  const r = /** @type {any} */ (e.target).closest("[data-rec]");
  if (r) {
    if (rec && rec.i === Number(r.dataset.rec)) { stopRecording(); return; }
    if (rec) { banner(`Already recording ${preset().buffs[rec.i].name}: one buff at a time`); return; }
    if (review && !confirm("Drop the recording that is waiting for review? Its pictures stay in the folder.")) return;
    review = null; drawReview();
    openRecDlg(Number(r.dataset.rec)); return;
  }
  const d = /** @type {any} */ (e.target).closest("[data-del]"); if (d) { preset().buffs.splice(Number(d.dataset.del), 1); resetWatch(); save(); drawBuffs(); return; }
  const b = /** @type {any} */ (e.target).closest("[data-learn]"); if (!b) return;
  if (!stream) { banner("Share the MapleStory window first"); return; }
  pendingLearn = Number(b.dataset.learn); banner(`Now click the ${preset().buffs[pendingLearn].name} icon in the preview`);
});
// watched area: drag on the full view, or type the numbers
{
  const full = $("full"), at = (e) => { const r = full.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  full.addEventListener("pointerdown", (e) => { full.setPointerCapture(e.pointerId); const p = at(e); dragFrom = { ...p, now: { x: p.x, y: p.y, w: 0, h: 0 } }; });
  full.addEventListener("pointermove", (e) => { if (!dragFrom) return; const p = at(e); dragFrom.now = { x: Math.min(p.x, dragFrom.x), y: Math.min(p.y, dragFrom.y), w: Math.abs(p.x - dragFrom.x), h: Math.abs(p.y - dragFrom.y) }; drawFull(); });
  full.addEventListener("pointerup", () => { if (!dragFrom) return; const a = dragFrom.now; dragFrom = null; if (a.w > .02 && a.h > .02) setArea(a); else drawFull(); });
  for (const k of ["areaX", "areaY", "areaW", "areaH"]) $(k).addEventListener("change", () => setArea({ x: $("areaX").value / 100, y: $("areaY").value / 100, w: $("areaW").value / 100, h: $("areaH").value / 100 }));
  $("areaReset").addEventListener("click", () => setArea({ ...AREA_DEFAULT }));
  // anchor + size in % from that corner
  const anchorApply = () => {
    const a = $("areaAnchor").value, w = $("anchorW").value / 100, h = $("anchorH").value / 100; if (!(w > 0 && h > 0)) return;
    setArea({ x: a[1] === "r" ? 1 - w : 0, y: a[0] === "b" ? 1 - h : 0, w, h });
  };
  for (const k of ["areaAnchor", "anchorW", "anchorH"]) $(k).addEventListener("change", anchorApply);
  $("iconPx").value = ICON_PX; $("iconPx").addEventListener("change", () => setIconPx(Number($("iconPx").value) || ICON));
  $("anchorW").value = Math.round(AREA.w * 1000) / 10; $("anchorH").value = Math.round(AREA.h * 1000) / 10;
  // arrow keys on the picture: move, Shift = resize, Alt = bigger steps
  full.tabIndex = 0;
  full.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); const s = (e.altKey ? 5 : 1) * .005;
    if (e.shiftKey) setArea({ ...AREA, w: AREA.w + d[0] * s, h: AREA.h + d[1] * s });
    else setArea({ ...AREA, x: AREA.x + d[0] * s, y: AREA.y + d[1] * s });
  });
  $("areaBox").addEventListener("toggle", drawFull);
  setInterval(() => { if (!dragFrom && !document.hidden) drawFull(); }, 2000);
  setArea(AREA);
}
// review of a recording: tick/untick frames, then save or discard
$("reviewGrid").addEventListener("change", (e) => { const k = /** @type {any} */ (e.target).dataset.rv; if (k == null || !review) return; review.frames[k].keep = /** @type {any} */ (e.target).checked; drawReview(); });
$("rvAll").addEventListener("click", () => { if (!review) return; review.frames.forEach((f) => f.keep = true); drawReview(); });
$("rvMatch").addEventListener("click", () => { if (!review) return; review.frames.forEach((f) => f.keep = f.match); drawReview(); });
$("rvSave").addEventListener("click", () => { if (review) saveReview(); });
/** @type {[string, () => void][]} */
const REVIEW_BUTTONS = [["rvTrim", rvTrim], ["rvRepeats", rvRepeats], ["rvOdd", rvOddOnes]];
for (const [id, fn] of REVIEW_BUTTONS) $(id).addEventListener("click", () => { if (review) { fn(); drawReview(); } });
$("rvSync").addEventListener("click", async () => { if (review) { await rvSync(); drawReview(); } });
$("rvOpen").addEventListener("click", () => postJson("/api/buffwatch/open", { session: review?.session || "" }));
$("recOpenAll").addEventListener("click", () => postJson("/api/buffwatch/open", { session: "" }));
// Record dialog: the buff's own settings, then start
let dlgI = null;
function openRecDlg(i) {
  const b = preset().buffs[i], c = cfgOf(b); dlgI = i;
  $("recDlgHead").textContent = `Record ${b.name}`;
  $("recHk").textContent = c.key ? `Starts when you press ${c.key === " " ? "Space" : c.key} in the game (or here), then cast the buff.` : "No hotkey set: starts at once. Set one in the buff's settings (⚙).";
  $("recSecs").value = c.secs; $("recEvery").value = c.every;
  $("recDlg").showModal();
}
$("recDlg").addEventListener("close", () => {
  const b = preset().buffs[dlgI]; if (!b) return;
  b.recSecs = Math.min(3600, Math.max(5, Number($("recSecs").value) || 240));
  b.recEvery = Math.min(5000, Math.max(100, Number($("recEvery").value) || 1000));
  recCfg = { ...recCfg, secs: b.recSecs, every: b.recEvery }; saveRecCfg();   // the default for the next new buff
  save();
  if ($("recDlg").returnValue === "go") { if (!stream) banner("Saved. Share the MapleStory window, then press Record again to start."); else armRecording(dlgI); }
  drawBuffs();
});
$("tplDlg").addEventListener("close", () => {
  if ($("tplDlg").returnValue !== "save") return;
  const b = preset().buffs[$("tplDlg").dataset.i], tp = TPL[b.name]; if (!tp) return;
  b.frameLeft = b.frameLeft || {};
  document.querySelectorAll("[data-tpl]").forEach((el) => { const t = tp[/** @type {any} */ (el).dataset.tpl]; const v = Number(/** @type {any} */ (el).value); if (Math.round(t.left) !== v) { b.frameLeft[t.f] = v; t.left = v; } });
  save(); banner(`${b.name}: frame times saved`);
});
$("rvDrop").addEventListener("click", () => { review = null; drawReview(); });
$("review").addEventListener("cancel", (e) => { e.preventDefault(); });   // Esc does not lose a recording: Save or Discard
// learning: click the icon in the preview; its 24x24 picture is kept
prev.addEventListener("click", (e) => {
  if (pendingCast != null) { const r = prev.getBoundingClientRect(); castAt(Math.round((e.clientX - r.left) * NW / r.width), Math.round((e.clientY - r.top) * NH / r.height)); return; }
  if (pendingLearn == null || !frameGrey) return;
  const r = prev.getBoundingClientRect();
  let cx = Math.round((e.clientX - r.left) * prev.width / r.width), cy = Math.round((e.clientY - r.top) * prev.height / r.height);
  // measure the icon by its dark outline around the click; if the size differs, rescale and take the picture again
  const box = outlineBox(cx, cy);
  if (box && Math.abs(box.size - ICON) > 2) {
    const old = ICON_PX; setIconPx(ICON_PX * box.size / ICON); takeArea();
    const f = old / ICON_PX; cx = Math.round(box.cx * f); cy = Math.round(box.cy * f);
    banner(`Icon size measured: ${ICON_PX} px. Learn your other buffs again at this size.`);
  } else if (box) { cx = box.cx; cy = box.cy; }
  const x = Math.min(frameW - ICON, Math.max(0, Math.round(cx - ICON / 2))), y = Math.min(frameH - ICON, Math.max(0, Math.round(cy - ICON / 2)));
  const b = preset().buffs[pendingLearn];
  b.ref = Array.from(patchAt(x, y)); banner(`Learned ${b.name}`); pendingLearn = null; was = {}; save(); drawBuffs();
});

// ---- picker: active buff skills and potions/food from the hub's catalogs ----
let SKILLS = [], ITEMS = [], SKILLDUR = {};
// seconds per skill level, keyed by the meowdb page path "job/skill" (data/knowledge/skill-durations.json)
const durKeyOf = (s) => String(s?.source_url || "").split("/skills/")[1] || "";
const durTable = (b) => (b?.durKey && SKILLDUR[b.durKey]) || null;
// the real length of a buff: the skill's own table at the level set for it (Haste level 4), an item's known length (a 10-minute
// potion), else what its recording measured
const realDur = (b) => { const t = durTable(b); if (t && b.lvl && t[b.lvl - 1]) return t[b.lvl - 1]; return b.known || b.duration || 0; };
const fmtDur = (sec) => (sec >= 60 ? Math.floor(sec / 60) + " min" + (sec % 60 ? " " + (sec % 60) + " s" : "") : sec + " s");
async function loadLists() {
  try { SKILLDUR = (await (await fetch("/data/knowledge/skill-durations.json")).json()).skills || {}; } catch {}
  try { const j = await (await fetch("/api/skills")).json(); SKILLS = Array.isArray(j.skills) ? j.skills : []; } catch {}
  try { const j = await (await fetch("/api/buffs")).json(); ITEMS = (j.buffs || []).filter((x) => x.duration_min > 0); } catch {}
  // every buff gets its clean icon from the files (by name), not the recorded one
  let fixed = 0;
  for (const p of state.presets) for (const b of p.buffs) if (!b.icon) { const hit = SKILLS.find((s) => s.name === b.name) || ITEMS.find((s) => s.name === b.name); const u = hit?.icon_url; if (u) { b.icon = u; b.iconId = hit.id ?? hit.skill_id ?? null; fixed++; } }
  // known lengths: a skill from its level, a potion from its fixed duration
  for (const p of state.presets) for (const b of p.buffs) {
    if (!b.durKey && b.src !== "item") { const s = SKILLS.find((x) => x.name === b.name && SKILLDUR[durKeyOf(x)]); if (s) { b.durKey = durKeyOf(s); fixed++; } }
    if (b.src === "item" && !b.known) { const it = ITEMS.find((x) => unent(x.name) === b.name); if (it) { b.known = it.duration_min * 60; if (!b.duration) b.duration = b.known; fixed++; } }
    // no level yet: the level whose length is nearest the recorded one, else the max level
    const t = durTable(b); if (t && (!b.lvl || b.lvlGuess)) { const near = b.duration ? t.reduce((k, d, j) => (d && Math.abs(d - b.duration) < Math.abs((t[k] || 0) - b.duration) ? j : k), 0) : t.length - 1; if (b.lvl !== near + 1) { b.lvl = near + 1; fixed++; } if (!b.duration) b.duration = t[near]; delete b.lvlGuess; }
  }
  if (fixed) save();
  drawBuffs();
}
// Attack skills hit monsters or enemies: never listed.
const ATTACK_RE = /\b(hurls?|fires?|strikes?|summons?|steal|monsters?|enemy|enemies)\b/i;
// Passive skills and procs: never listed.
const PASSIVE_RE = /(chance|when (landing|using|you)|Final Attack|passive|always)/i;
// Active, timed buffs you cast yourself.
function isBuffSkill(s) {
  if (!s || !s.name) return false;
  if (/^(Dark Sight|Nimble Feet)$/i.test(s.name)) return true;   // timed buffs whose text does not say so
  const d = s.description || "";
  if (ATTACK_RE.test(d) || PASSIVE_RE.test(d) || PASSIVE_RE.test(s.name)) return false;
  return !!s.duration || /temporar|for (a )?(certain |set )?(duration|time)|self-only|party/i.test(d);
}
let CANDS = [];
// Every job also has the skills of the jobs before it: an Assassin has Beginner, Thief (Rogue) and Assassin skills.
const JOB_PARENT = {
  Warrior: "Beginner", Fighter: "Warrior", Crusader: "Fighter", Page: "Warrior", "White Knight": "Page", Spearman: "Warrior", "Dragon Knight": "Spearman",
  Magician: "Beginner", "F/P Wizard": "Magician", "F/P Mage": "F/P Wizard", "I/L Wizard": "Magician", "I/L Mage": "I/L Wizard", Cleric: "Magician", Priest: "Cleric",
  Bowman: "Beginner", Hunter: "Bowman", Ranger: "Hunter", Crossbowman: "Bowman", Sniper: "Crossbowman",
  Thief: "Beginner", Assassin: "Thief", Hermit: "Assassin", Bandit: "Thief", "Chief Bandit": "Bandit",
};
const JOB_ALIAS = { rogue: "Thief", "fire/poison wizard": "F/P Wizard", "ice/lightning wizard": "I/L Wizard", "fire/poison mage": "F/P Mage", "ice/lightning mage": "I/L Mage", crossbow: "Crossbowman", archer: "Bowman", mage: "Magician" };
function jobLine(job) {
  if (!job) return null;
  const all = Object.keys(JOB_PARENT).concat("Beginner");
  let j = all.find((x) => x.toLowerCase() === job.toLowerCase()) || JOB_ALIAS[job.toLowerCase()]; if (!j) return null;
  const line = new Set(); for (; j; j = JOB_PARENT[j]) line.add(j); return line;
}
// Potions and food, grouped by their kind from meowdb / cozy.markets. Buffs you cannot use yourself get their own group.
const NOT_SELF = /EXP Coupon|^Cider$|Inkwell's Blessing|GM's Blessing/i;
const unent = (s) => String(s ?? "").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const itemGroup = (i) => NOT_SELF.test(unent(i.name)) ? "Given by events or GMs (cannot be used yourself)" : (i.subtype || i.category || "Other");
const CLASS_OF = (job) => { let j = job; while (j && JOB_PARENT[j] && JOB_PARENT[j] !== "Beginner") j = JOB_PARENT[j]; return j || ""; };
const RANK_ORDER = ["Beginner", "1st Job", "2nd Job", "3rd Job", "4th Job"];
function drawCands() {
  const kind = $("pkind").value, q = $("pq").value.trim().toLowerCase();
  const prev = $("pjobf").value, wasKind = $("pjobf").dataset.kind;
  let list;
  if (kind === "item") {
    const groups = [...new Set(ITEMS.map(itemGroup))].sort((a, b) => (a.startsWith("Given") ? 1 : 0) - (b.startsWith("Given") ? 1 : 0) || a.localeCompare(b));
    const cur = wasKind === "item" ? prev : "";
    fresh(html`<option value="">All groups</option>${groups.map((g) => html`<option value=${g} ?selected=${g === cur}>${g}</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Group"); $("pjobf").dataset.kind = "item";
    const g = $("pjobf").value;
    list = ITEMS.filter((i) => (!g || itemGroup(i) === g) && (!q || unent(i.name).toLowerCase().includes(q)))
      .sort((a, b) => itemGroup(a).localeCompare(itemGroup(b)) || unent(a.name).localeCompare(unent(b.name)))
      .map((i) => ({ name: unent(i.name), icon: fixIcon(unent(i.name), i.icon_url), group: itemGroup(i), note: fmtDur(i.duration_min * 60), known: i.duration_min * 60 }));
  } else if (SKB) {
    const cur = wasKind === "skill-line" ? prev : "";
    fresh(html`<option value="">${SKB.line.join(", ")}</option>${SKB.line.map((j) => html`<option value=${j} ?selected=${j === cur}>${j} only</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Job"); $("pjobf").dataset.kind = "skill-line";
    const sel = $("pjobf").value, lv = preset().skills || {};
    list = SKB.jobs.filter((j) => !sel || j.job === sel).flatMap((j) => j.skills.filter((s) => s.buff && (!q || s.name.toLowerCase().includes(q))).map((s) => {
      const L = Number(lv[s.name]) || 0, sec = buffSeconds(s, L);
      return { name: s.name, icon: s.icon, durKey: s.durations ? s.durKey : null, lvl: L, known: null, skillSec: sec, group: j.job, note: L ? `Lv ${L}${sec ? " · " + fmtS(sec) : ""}` : "not learned (0 SP)" };
    }));
  } else {
    const presetJob = jobLine(preset().job) ? preset().job : "";
    const cur = wasKind === "skill" ? prev : (presetJob ? "@preset" : "");
    fresh(html`${presetJob ? html`<option value="@preset" ?selected=${cur === "@preset"}>${presetJob} and earlier jobs</option>` : nothing}<option value="" ?selected=${cur === ""}>All job types</option>${["Warrior", "Magician", "Bowman", "Thief"].map((j) => html`<option value=${j} ?selected=${j === cur}>${j}</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Job type"); $("pjobf").dataset.kind = "skill";
    const sel = $("pjobf").value, line = sel === "@preset" ? jobLine(presetJob) : null;
    const seen = new Set();
    // a skill counts as a buff when its level table gives a length, or its text says it is timed
    const isBuff = (s) => !!SKILLDUR[durKeyOf(s)] || isBuffSkill(s);
    list = SKILLS.filter(isBuff).filter((s) => (line ? line.has(s.job) : !sel || s.job === "Beginner" || CLASS_OF(s.job) === sel) && (!q || s.name.toLowerCase().includes(q)))
      .filter((s) => { const k = s.name + "|" + s.job; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => RANK_ORDER.indexOf(a.job === "Beginner" ? "Beginner" : a.rank) - RANK_ORDER.indexOf(b.job === "Beginner" ? "Beginner" : b.rank) || (a.job || "").localeCompare(b.job || "") || a.name.localeCompare(b.name))
      .map((s) => { const t = SKILLDUR[durKeyOf(s)]; return { name: s.name, icon: s.icon_url, durKey: t ? durKeyOf(s) : null, group: s.job === "Beginner" ? "Beginner" : (s.rank || "Other") + (sel && sel !== "@preset" ? "" : " · " + CLASS_OF(s.job)), note: (s.job || "") + (t ? " · up to " + fmtDur(Math.max(...t.filter(Boolean))) : "") }; });
  }
  CANDS = list.slice(0, 300);
  const have = new Set(preset().buffs.map((b) => b.name)), groups = [];
  CANDS.forEach((c, i) => { let g = groups.find((x) => x.name === c.group); if (!g) groups.push(g = { name: c.group, items: [] }); g.items.push([c, i]); });
  fresh(CANDS.length ? groups.map((g) => html`<div class="cgroup"><h4>${g.name}</h4><div class="cgrid">${g.items.map(([c, i]) => html`<label class=${"cand" + (have.has(c.name) ? " is-in" : "")} title=${have.has(c.name) ? "Already added" : "Click to pick"}><input type="checkbox" data-cand=${i} ?disabled=${have.has(c.name)}><img src=${c.icon || ""} alt=""><span>${c.name}</span><small>${c.note}</small></label>`)}</div></div>`) : html`<p class="note">${SKILLS.length || ITEMS.length ? "Nothing matches." : "The skill and item lists did not load from the hub."}</p>`, $("cands"));
  $("candNote").textContent = CANDS.length + " shown";
}
["pkind", "pjobf"].forEach((id) => $(id).addEventListener("change", drawCands));
$("pq").addEventListener("input", drawCands);
$("addSel").addEventListener("click", () => {
  const p = preset(); let added = 0;
  document.querySelectorAll("[data-cand]:checked").forEach((el) => {
    const c = CANDS[Number(/** @type {any} */ (el).dataset.cand)]; if (!c || p.buffs.some((b) => b.name === c.name)) return;
    const t = c.durKey ? SKILLDUR[c.durKey] : null, lv = c.lvl || (t ? t.length : null);
    p.buffs.push({ name: c.name, icon: c.icon, ref: null, src: $("pkind").value === "item" ? "item" : "skill", countAt: COUNT_DEFAULT, durKey: c.durKey || null, lvl: lv, known: c.known || null, duration: c.known || c.skillSec || (t && lv ? t[lv - 1] : 0) }); added++; refFromIcon(p.buffs[p.buffs.length - 1]);
  });
  if (added) { save(); resetWatch(); drawBuffs(); drawCands(); }
  banner(added ? `Added ${added}. Now press Learn picture on each.` : "Tick the buffs to add first");
});

$("share").addEventListener("click", async () => {
  try {
    // the window is taken at its own size (no scaling, so icons stay sharp), 10 frames a second
    // (a buff's picture changes once a second; 10 a second sees a lost buff within 0.1 s). "Window" sharing, no audio, no cursor.
    const V = { frameRate: { ideal: 20, max: 20 }, cursor: "never", displaySurface: "window" };   // no size: the window's own pixels, never rescaled (rescaling blurs the icons)
    stream = await navigator.mediaDevices.getDisplayMedia({ video: V, audio: false, selfBrowserSurface: "exclude", surfaceSwitching: "include", monitorTypeSurfaces: "exclude" });
    const track = stream.getVideoTracks()[0];
    try { track.contentHint = "detail"; await track.applyConstraints({ frameRate: V.frameRate }); } catch {}
    try { await track.applyConstraints({ frameRate: V.frameRate, resizeMode: "none" }); } catch {}
    stream.getVideoTracks().forEach((t) => t.addEventListener("ended", endShare));   // "Stop sharing" in the browser bar
    video.srcObject = stream;
    useProc = typeof MediaStreamTrackProcessor === "function";
    if (useProc) { readFrames(track).catch(() => { useProc = false; video.play().catch(() => {}); }); for (let n = 0; n < 50 && !FR; n++) await new Promise((r) => setTimeout(r, 40)); }
    if (!useProc || !FR) { useProc = false; await video.play(); }
    // a new capture size (window resized, or the 1366x768 cap) makes the icon another size: find it again
    if (SIZES[sizeKey()]) useSize(SIZES[sizeKey()]); else for (const b of preset().buffs) if (b.tplW && b.tplVW !== SW()) { delete b.tplW; b.tplVW = SW(); } save();
    $("share").disabled = true; $("stop").disabled = false; $("recMap").disabled = false;
    $("shareNote").textContent = "Watching. Press a Learn button, then click that icon in the preview.";
    shareAt = Date.now(); loop = bgTimer.every(tick, TICK_MS); shareBus.set(stream);
  } catch { banner("Sharing was not started"); }
});
// ends the screen share completely: the capture, the video element and the watch loop
function endShare() {
  bgTimer.stop(loop); loop = null; stopNags();
  if (stream) stream.getTracks().forEach((t) => { t.removeEventListener("ended", endShare); t.stop(); });
  shareBus.set(null); video.pause(); video.srcObject = null; stream = null; frameGrey = null; FR?.close(); FR = null;
  $("share").disabled = false; $("stop").disabled = true; $("recMap").disabled = true; $("shareNote").textContent = "Sharing stopped.";
}
$("stop").addEventListener("click", endShare);
shareBus.ask.share = () => $("share").click(); shareBus.ask.stop = endShare;

// ---- tabs: Alert design opens inside this page, so the screen share keeps running ----
const TABS = ["watch", "vitals", "rules", "map", "design"];
const BUFF_CARDS = ["cScreen", "cPreset", "cAdd", "cBuffs"];
function showTab(which) {
  const fr = $("designFrame");
  for (const id of BUFF_CARDS) $(id).hidden = which !== "watch";
  for (const w of ["vitals", "rules", "map"]) $(w + "Host").hidden = which !== w;
  if (which === "design" && !fr.src) { fr.onload = () => fr.contentWindow?.postMessage({ designVisible: !fr.hidden }, location.origin); fr.src = "/hub/overlay.html?embed=1"; }
  fr.hidden = which !== "design";
  document.querySelector("main").style.width = which === "design" ? "100%" : "";
  for (const w of TABS) { const a = $("tab" + w[0].toUpperCase() + w.slice(1)); a.setAttribute("aria-selected", String(w === which)); if (w === which) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  try { fr.contentWindow?.postMessage({ designVisible: which === "design" }, location.origin); } catch {}
}
for (const w of TABS) $("tab" + w[0].toUpperCase() + w.slice(1)).addEventListener("click", (e) => { e.preventDefault(); history.replaceState(null, "", "#" + w); showTab(w); });
addEventListener("message", (e) => { if (e.origin === location.origin && e.data?.frameHeight) $("designFrame").style.height = e.data.frameHeight + "px"; });
{ const w = location.hash.slice(1); if (TABS.includes(w) && w !== "watch") showTab(w); }

drawAll();
loadLists().then(drawCands);
