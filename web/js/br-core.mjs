// Maple Watch reader: settings, sounds and capture (split from buff-reader.mjs).
import { initShell } from "/shared/js/shell.mjs";
import { html, fresh } from "/shared/js/view.mjs";
import { enableCollapse } from "/shared/js/collapse.mjs";
import { postJson } from "./br-record.mjs";
import { pos, set_pos } from "./br-match.mjs";
import { clearAlert, drawBuffs, openSet, voices } from "./br-ui.mjs";

enableCollapse();
initShell({ appId: "buffs", arrange: [{ at: "#watch-grid", block: ".tile-surface", flatten: [".mw-flat"] }], defaultNav: "left", defaultShape: "soft", footer: { about: "Reads the buff icons in the top-right of your MapleStory window through screen sharing. Nothing is sent to the game." } });

// old browser keys (msc.buffWatch.*) are copied once to the new names (msc.mwatch.*); the old ones stay, so nothing is lost
try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (k.startsWith("msc.buffWatch.")) { const n = "msc.mwatch." + k.slice(14); if (localStorage.getItem(n) === null) localStorage.setItem(n, localStorage.getItem(k) || ""); } } } catch { /* storage blocked: the page runs without it */ }
export const KEY = "msc.mwatch.v5", OLD = "msc.mwatch.v4", REPEAT_KEY = "msc.mwatch.repeatMs", SOUND_KEY = "msc.mwatch.sound";
export const SOUNDS = {
  chime: [[880, 0, .18], [1320, .2, .25]],
  beep: [[660, 0, .12], [660, .18, .12], [660, .36, .12]],
  alarm: [[1000, 0, .2], [700, .22, .2], [1000, .44, .2], [700, .66, .2]],
  low: [[330, 0, .4]],
};
export const TICK = [[1200, 0, .08]];           // one short tick per second of countdown
export const LABEL = { chime: "Chime", beep: "Three beeps", alarm: "Alarm", low: "Low tone" };
// Where to look: the top-right corner of the shared window (fractions of its size).
// the part of the shared window that is watched (fractions of its width and height); set by dragging on the full view, kept in this browser
export const AREA_KEY = "msc.mwatch.area.v1", AREA_DEFAULT = { x: .80, y: 0, w: .20, h: .14 };
export let AREA = (() => { try { const a = JSON.parse(localStorage.getItem(AREA_KEY)); return a && a.w > .01 && a.h > .01 ? a : { ...AREA_DEFAULT }; } catch { return { ...AREA_DEFAULT }; } })();
export function setArea(a) {
  const c = (v) => Math.min(1, Math.max(0, v));
  AREA = { x: c(a.x), y: c(a.y), w: Math.max(.02, Math.min(1 - c(a.x), a.w)), h: Math.max(.02, Math.min(1 - c(a.y), a.h)) };
  try { localStorage.setItem(AREA_KEY, JSON.stringify(AREA)); } catch {}
  for (const k of ["areaX", "areaY", "areaW", "areaH"]) { const el = document.getElementById(k); if (el) /** @type {any} */ (el).value = Math.round(AREA[{ areaX: "x", areaY: "y", areaW: "w", areaH: "h" }[k]] * 1000) / 10; }
  for (const [k, v] of [["anchorW", AREA.w], ["anchorH", AREA.h]]) { const el = document.getElementById(k); if (el) /** @type {any} */ (el).value = Math.round(v * 1000) / 10; }
  if (typeof pos !== "undefined") { set_pos({}); }   // icons are searched again inside the new area
  drawFull();
}
// the whole shared window at its own full resolution (the page shows it scaled), once a second, with the watched area drawn on it; drag on it to choose a new area
export let dragFrom = null;
export function drawFull() {
  const c = document.getElementById("full"); if (!c || typeof video === "undefined" || !SW() || !c.closest("details")?.open) return;
  const vw = SW(), vh = SH(); /** @type {any} */ (c).height = vh; /** @type {any} */ (c).width = vw;
  const cx = /** @type {any} */ (c).getContext("2d"); cx.drawImage(SRC(), 0, 0, /** @type {any} */ (c).width, /** @type {any} */ (c).height);
  const a = dragFrom?.now || AREA;
  cx.strokeStyle = "#f0952e"; cx.lineWidth = Math.max(2, Math.round(vw / 480)); cx.setLineDash(dragFrom ? [5, 4] : []);
  cx.strokeRect(a.x * /** @type {any} */ (c).width, a.y * /** @type {any} */ (c).height, a.w * /** @type {any} */ (c).width, a.h * /** @type {any} */ (c).height);
}
export const ICON = 24;          // a buff icon is matched as a 24x24 picture
export const COUNT_CHOICES = [0, 10, 5, 4, 3, 2, 1];   // 0 = no countdown
export const COUNT_DEFAULT = 5;

/** @param {string} id @returns {any} */
export const $ = (id) => document.getElementById(id);

// ---- saved presets (per browser) ----
export function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.presets) && s.presets.length) return s; } catch {}
  let old = null; try { old = JSON.parse(localStorage.getItem(OLD)); } catch {}
  const src = old?.presets?.[0]?.buffs ?? old?.buffs ?? [{ name: "Claw Booster" }, { name: "Haste" }, { name: "Warrior Potion" }];
  const p = { id: "p" + Date.now(), name: "Default", level: "", job: "", buffs: src.map((b) => ({ name: b.name, ref: b.ref || null, icon: b.icon || null, src: b.src || "manual", countAt: COUNT_DEFAULT })) };
  return { presets: [p], active: p.id };
}
export let state = load();
// Settings are kept in this browser and also on the hub (small fields only): a browser that forgets its storage gets its hotkeys and buffs back.
let hubPrefT = 0;
const saveHub = () => { clearTimeout(hubPrefT); hubPrefT = /** @type {any} */ (setTimeout)(() => { try { postJson("/api/mwatch/prefs", { presets: state.presets.map((p) => ({ name: p.name, buffs: p.buffs.map((b) => ({ name: b.name, hotkey: b.hotkey || "", off: !!b.off, duration: b.duration, countAt: b.countAt, src: b.src, gameId: b.gameId, lvl: b.lvl, durKey: b.durKey })) })) }); } catch { /* hub off */ } }, 2500); };
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} saveHub(); };
export const preset = () => state.presets.find((p) => p.id === state.active) || state.presets[0];
state.active = preset().id;

// ---- sounds and speech ----
export const soundSel = $("sound");
fresh(Object.keys(SOUNDS).map((k) => html`<option value=${k}>${LABEL[k]}</option>`), soundSel);
try { soundSel.value = localStorage.getItem(SOUND_KEY) || "chime"; } catch {}
soundSel.addEventListener("change", () => { try { localStorage.setItem(SOUND_KEY, soundSel.value); } catch {} });
let ctx = null;
export function play(notes) {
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
export const playChosen = () => play(SOUNDS[soundSel.value] || SOUNDS.chime);
export const playTone = (tone) => { if (tone !== "none") play(SOUNDS[tone] || SOUNDS.chime); };
/** @type {ReturnType<typeof setTimeout> | undefined} */
let bannerTimer;
export function banner(text) { const b = $("banner"); b.textContent = text; b.classList.add("on"); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove("on"), 8000); }
export const nags = {};
export const nagFn = {}, stops = {};
export function endAlert(i) { const had = i in nags || i in voices; clearInterval(nags[i]); delete nags[i]; clearTimeout(voices[i]); delete voices[i]; if (had) { try { speechSynthesis.cancel(); } catch {} clearAlert(preset().buffs[i]?.name || ""); } delete nagFn[i]; clearTimeout(stops[i]); delete stops[i]; }
export function stopNags() { for (const k of Object.keys(nags)) endAlert(k); $("banner").classList.remove("on"); }
$("banner").addEventListener("click", stopNags);
$("test").addEventListener("click", () => { playChosen(); banner("Test: this is the recast sound"); });

// ---- the shared window: the top-right area, one frame a second, at its real size ----
export const video = document.createElement("video"); video.muted = true; video.playsInline = true;
// Frames come straight from the capture track (MediaStreamTrackProcessor): unlike a hidden <video>, which Chrome stops updating
// while the tab is in the background, the track keeps delivering. The newest frame is kept, the older one closed at once,
// so only one frame is ever held. Without it (other browsers) the <video> is the source, as before.
export var FR = null, frameCount = 0, useProc = false, frameAt = performance.now(), frozenShown = false;
export async function readFrames(track) {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; FR?.close(); FR = value; frameCount++; frameAt = performance.now(); } }
  finally { FR?.close(); FR = null; useProc = false; }
}
export function SRC() { return FR || video; }
export function SW() { return FR ? FR.displayWidth : video.videoWidth; }
export function SH() { return FR ? FR.displayHeight : video.videoHeight; }
const grab = document.createElement("canvas");
const gctx = grab.getContext("2d", { willReadFrequently: true });
export const prev = $("preview"), pctx = prev.getContext("2d");
export let stream = null, loop = null, frameGrey = null, frameW = 0, frameH = 0;

// Real icon size on screen (it grows with the game resolution). The area is scaled so one icon is always ICON pixels for matching.
const ICONPX_KEY = "msc.mwatch.iconPx.v1";
export let ICON_PX = Number(localStorage.getItem(ICONPX_KEY)) || ICON;
export function setIconPx(px) {
  ICON_PX = Math.max(12, Math.min(96, Math.round(px))); try { localStorage.setItem(ICONPX_KEY, String(ICON_PX)); } catch {}
  const el = document.getElementById("iconPx"); if (el) /** @type {any} */ (el).value = ICON_PX;
  if (typeof pos !== "undefined") { set_pos({}); }
}
// The game can run at any resolution (800x600 up to 3840x2160, windowed or full screen), so icon size is never assumed:
// when the learned icons are not found, every size from 16 to 72 px is tried and the best match wins (normalised
// cross-correlation compares the pattern of light and dark, so the exact pixels and brightness do not matter).
export function takeArea(quiet = false) {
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
export function outlineBox(cx, cy) {
  const dark = (x, y) => frameGrey[y * frameW + x] < 45, lim = ICON * 3;
  const walk = (dx, dy) => { for (let n = 2; n < lim; n++) { const x = cx + dx * n, y = cy + dy * n; if (x < 0 || y < 0 || x >= frameW || y >= frameH) return null; if (dark(x, y)) return n; } return null; };
  const l = walk(-1, 0), r = walk(1, 0), u = walk(0, -1), d = walk(0, 1);
  if (l == null || r == null || u == null || d == null) return null;
  const w = l + r + 1, h = u + d + 1; if (Math.abs(w - h) > Math.max(3, w * .2)) return null;
  return { cx: Math.round(cx + (r - l) / 2), cy: Math.round(cy + (d - u) / 2), size: Math.round((w + h) / 2) };
}
export function patchAt(x, y) { const p = new Float32Array(ICON * ICON); for (let j = 0; j < ICON; j++) for (let i = 0; i < ICON; i++) p[j * ICON + i] = frameGrey[(y + j) * frameW + x + i]; return p; }
export function ncc(a, b) {
  const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let num = 0, da = 0, db = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
// coarse-to-fine: every 3rd pixel first, then the best spot pixel by pixel (about 9x less work than a full scan)
// an icon that is not up is searched for at most every 3 s, not every second
export const lastSearch = {};

// The seconds shown under a buff icon: the strip just below it, read by the browser's text recogniser (digits only).

export const set_loop = (v) => { loop = v; };
export const set_stream = (v) => { stream = v; };
export const set_frameGrey = (v) => { frameGrey = v; };
export const set_FR = (v) => { FR = v; };
export const set_useProc = (v) => { useProc = v; };
export const set_frozenShown = (v) => { frozenShown = v; };
export const set_dragFrom = (v) => { dragFrom = v; };
