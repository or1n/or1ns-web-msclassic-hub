import { padArea } from "/hub/js/pin-area.mjs";
import { missingKeys, mergeBoxes, RESCAN_MS } from "/hub/js/vitals-missing.mjs";
import { html, svg, nothing, draw, ref, sty } from "/shared/js/view.mjs";
import { workerUrl } from "/shared/js/worker-url.mjs";
import { createTracker, short, duration } from "/formulas/exp.mjs";
import { createCapture, ticker } from "/hub/js/capture.mjs";
import { onFps } from "/hub/js/parse-rate-store.mjs";
import { periodMs } from "/formulas/parse-rate.mjs";
import { readRecord } from "/hub/js/last-read.mjs";


const KEY = "msclassic.vitals.v1", WINDOWS = [[0, "Whole session"], [60_000, "1 min"], [300_000, "5 min"], [900_000, "15 min"], [3_600_000, "1 hour"]];
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saved = load();
// where HP and MP, and where EXP, are read from: fractions of the whole window (the window's own proportions), or null = found automatically
const AREAS_KEY = "msclassic.vitals.areas.v1";
const loadAreas = () => { try { const a = JSON.parse(localStorage.getItem(AREAS_KEY)); const ok = (r) => (r && r.w > 0.01 && r.h > 0.01 ? { x: +r.x, y: +r.y, w: +r.w, h: +r.h } : null); return { vitals: ok(a?.vitals), exp: ok(a?.exp) }; } catch { return { vitals: null, exp: null }; } };
const saveAreas = () => { try { localStorage.setItem(AREAS_KEY, JSON.stringify(S.areas)); } catch { /* not kept */ } };
const S = { expMisses: 0, pinFails: 0, fps: 5, areas: { vitals: null, exp: null }, pick: null, scanStep: 0, scanKey: "all", part: null, sharing: false, status: "Not sharing", ready: false, hp: null, mp: null, exp: null, boxes: null, tol: "strict", misses: 0, lastSeen: 0, windowMs: 0, sprites: true, scanMs: null, readMs: null, error: "", stats: null, series: [], lines: [] };
S.areas = loadAreas();
/** For looking at what the scanner sees (the lines it found), from the browser console: __vitals.lines */
globalThis.__vitals = S;
const tracker = createTracker({ windowMs: S.windowMs }); tracker.restore(saved.tracker);
const cap = createCapture();
let fonts = null, worker = null, busy = false, id = 0, lastScan = 0, lastGrab = null, lastPost = 0, lastDraw = 0;
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ tracker: tracker.snapshot() })); } catch { /* storage full: the session just is not kept */ } };

// ---- reading
async function boot() {
  try {
    const r = await fetch("/data/game/vitals-fonts.json"); if (!r.ok) throw new Error("fonts " + r.status); fonts = await r.json();
    worker = new Worker(workerUrl("/hub/vitals-worker.js"), { type: "module" });
    worker.onmessage = onWorker; worker.onerror = (e) => { S.error = "Reader failed: " + (e.message || "unknown"); busy = false; render(); };
    worker.postMessage({ type: "init", fonts });
    await Promise.all(Object.values(fonts.fonts).map((f) => new Promise((/** @type {(v?: any) => void} */ res) => { const im = new Image(); im.onload = () => { f.img = im; res(); }; im.onerror = res; im.src = f.atlas; })));
  } catch (e) { S.error = "Could not load the game fonts: " + e.message; }
  render();
}
function onWorker(e) {
  const m = e.data;
  if (m.type === "ready") { S.ready = true; return render(); }
  busy = false;
  if (m.type === "scan") {
    S.scanMs = m.ms; S.lines = m.lines;
    if (S.scanKey === "all") {
      if (m.vitals.hp || m.vitals.mp || m.vitals.exp) { S.boxes = mergeBoxes(S.boxes, m.boxes); S.tol = m.tolerance; S.misses = 0; apply(m.vitals); S.status = "Reading"; } else if (!S.boxes) { if (S.areas.vitals || S.areas.exp) S.pinFails++; S.status = "Looking for the status bar…"; }
    } else {   // an HP and MP area and an EXP area: each is scanned on its own, then the finds are put together
      S.part = S.part || { boxes: {}, vitals: {} };
      for (const k of S.scanKey === "vitals" ? ["hp", "mp"] : ["exp"]) { if (m.boxes?.[k]) S.part.boxes[k] = m.boxes[k]; if (m.vitals?.[k]) S.part.vitals[k] = m.vitals[k]; }
      S.scanStep++;
      if (S.scanKey === "exp") {
        const p = S.part; S.part = null;
        if (Object.keys(p.boxes).length) { S.boxes = mergeBoxes(S.boxes, p.boxes); S.tol = m.tolerance; S.misses = 0; apply({ hp: p.vitals.hp || null, mp: p.vitals.mp || null, exp: p.vitals.exp || null }); S.status = "Reading"; } else if (!S.boxes) S.status = "Nothing found in the chosen areas: move or enlarge them";
      }
    }
  } else if (m.type === "read") {
    S.readMs = m.ms; const any = m.vitals.hp || m.vitals.mp || m.vitals.exp;
    if (S.boxes?.exp) { S.expMisses = m.vitals.exp ? 0 : S.expMisses + 1; if (S.expMisses >= 30) { delete S.boxes.exp; S.expMisses = 0; } }   // an EXP place that stopped reading is looked for again
    if (any) { S.misses = 0; apply(m.vitals); const t = Date.now(); if (t - lastPost >= 100) { lastPost = t; S.stats = tracker.stats(t); post(); } } else if (++S.misses >= 12) { S.boxes = null; S.status = "Lost the bar, looking again…"; }
  }
  const t = performance.now(); if (m.type === "read" && t - lastDraw < 250) return; lastDraw = t; render();   // the page redraws four times a second at most; the numbers go to the overlay on every read
}
function apply(v) {
  const now = Date.now(); S.lastSeen = now;
  queueMicrotask(() => H.onTick({ hp: v.hp || S.hp, mp: v.mp || S.mp, exp: v.exp || S.exp }, now));   // every read (about 100 ms): the alerts and the session counters
  if (v.hp && v.hp.max > 0 && v.hp.cur <= v.hp.max) S.hp = v.hp;
  if (v.mp && v.mp.max > 0 && v.mp.cur <= v.mp.max) S.mp = v.mp;
  if (v.exp) { S.exp = v.exp; tracker.push({ t: now, exp: v.exp.cur, pct: v.exp.pct }); }
}
/** How much of the window, from the bottom, is taken: the usual status bar part, or more when a chosen area reaches higher. */
function grabFraction() { const ys = [S.areas.vitals, S.areas.exp].filter(Boolean).map((a) => a.y); return ys.length ? Math.min(1, Math.max(0.4, 1 - Math.min(...ys))) : 0.4; }
/** An area (fractions of the window) in pixels of the grabbed picture. */
function regionOf(a, g) { if (!a) return null; const fh = g.y0 + g.h, x = Math.max(0, Math.round(a.x * g.w)), y = Math.max(0, Math.round(a.y * fh - g.y0)), w = Math.min(g.w - x, Math.round(a.w * g.w)), h = Math.min(g.h - y, Math.round(a.h * fh)); return w > 8 && h > 8 ? { x, y, w, h } : null; }
/** What the next scan looks at: everything (automatic), one area, or the two areas one after the other. */
/** After this many scans that found nothing inside the pinned areas, the whole status bar is searched (the page keeps reading instead of showing nothing). */
const PIN_GIVE_UP = 3;
function scanPlan(g) {
  const A = S.pinFails >= PIN_GIVE_UP ? { vitals: null, exp: null } : { vitals: padArea(S.areas.vitals), exp: padArea(S.areas.exp) };
  if (A.vitals && A.exp) { const key = S.scanStep % 2 === 0 ? "vitals" : "exp"; return { key, region: regionOf(A[key], g) }; }
  return { key: "all", region: regionOf(A.vitals || A.exp, g) };
}
function step() {
  if (!cap.active || !worker || !S.ready || busy) return;
  const now = performance.now();
  if (!S.boxes && now - lastScan < 1500) return;
  const g = cap.grab(grabFraction()); if (!g) return; lastGrab = g; busy = true; id++;
  // while something is still missing, the whole status bar is searched now and then: what was found keeps being read in between
  const again = S.boxes && missingKeys(S.boxes).length > 0 && now - lastScan >= RESCAN_MS;
  if (!S.boxes || again) { lastScan = now; const plan = again ? { key: "all", region: null } : scanPlan(g); S.scanKey = plan.key; worker.postMessage({ type: "scan", id, rgba: g.rgba, w: g.w, h: g.h, region: plan.region }, [g.rgba]); }
  else worker.postMessage({ type: "read", id, rgba: g.rgba, w: g.w, h: g.h, boxes: S.boxes }, [g.rgba]);
}
function everySecond() {
  S.stats = tracker.stats(Date.now()); S.series = tracker.series(160);
  if (S.exp && Date.now() - S.lastSeen > 5000 && cap.active) S.status = "No reading for 5 s (is the status bar visible?)";
  if (Date.now() - lastPost > 900) { lastPost = Date.now(); post(); }
  H.onReading({ hp: S.hp, mp: S.mp, exp: S.exp }, Date.now()); persist(); render();
}
const PAGE = Math.random().toString(36).slice(2, 10);   // names this page to the hub: a page that is not sharing never overrides the one that is
let posting = false;
function post() {
  if (!cap.active && !posting) return;   // an idle page says nothing (it only announces once that it stopped)
  posting = cap.active;
  fetch("/api/vitals/state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page: PAGE, sharing: cap.active, hp: S.hp, mp: S.mp, exp: S.exp, stats: S.stats, ...(H.extra?.() || {}) }) }).catch(() => {});
}

// ---- actions
/** The one screen share belongs to Maple Watch (the Buffs tab owns the picker); this reader only reads a copy of it. */
function share() { S.error = ""; H.requestShare(); }
export async function attachShare(stream) {
  try { const sz = await cap.attach(stream, () => { S.sharing = false; S.status = "Sharing stopped"; S.boxes = null; render(); }); S.sharing = true; S.status = "Looking for the status bar…"; S.boxes = null; S.misses = 0; lastScan = 0; S.size = sz; }
  catch (e) { S.error = "Could not read the share: " + e.message; }
  render();
}
/** The whole shared window as a canvas (or null when nothing is shared): the one capture every reader uses. */
export const fullFrame = () => cap.full();
/** What one read costs now (ms, measured in the reader worker), for the parse rate card. */
/**
 * What was read, as plain records (last-read.mjs): { hp, mp, exp, level } with the box in pixels of the whole shared picture (game size),
 * the parsed value, the confidence (the scanner's score, null if none) and the age. The level is not read from the screen yet: its record has no value.
 */
export const lastRead = (now = Date.now()) => {
  const g = lastGrab, frame = g ? { w: g.w, h: g.y0 + g.h } : null, at = S.lastSeen || 0;
  const one = (k, value) => { const b = S.boxes?.[k]; const box = b?.box;
    return readRecord({ kind: k, rect: box && g ? { x: box.x, y: box.y + g.y0, w: box.w, h: box.h } : null, frame, value: value ? { ...value } : null, confidence: b && typeof b.score === "number" ? b.score : null, at: value ? at : 0 }, now); };
  return { hp: one("hp", S.hp), mp: one("mp", S.mp), exp: one("exp", S.exp), level: readRecord({ kind: "level" }, now) };
};
export const readCost = () => ({ readMs: typeof S.readMs === "number" && S.sharing ? S.readMs : null });
/** The rough areas the user pinned in Setup (fractions of the window, or null = automatic). The reader finds the exact part inside them. */
export function setAreas(a) {
  const ok = (r) => (r && r.w > 0.01 && r.h > 0.01 ? { x: +r.x, y: +r.y, w: +r.w, h: +r.h } : null), n = { vitals: ok(a?.vitals), exp: ok(a?.exp) };
  if (JSON.stringify(n) === JSON.stringify(S.areas)) return; S.areas = n; saveAreas(); S.boxes = null; S.misses = 0; S.pinFails = 0;
}
export function detachShare() { cap.stop(); S.sharing = false; S.boxes = null; S.status = "Not sharing"; post(); render(); }
function stop() { H.requestStop(); }
export function resetSession() { tracker.reset(); S.stats = tracker.stats(Date.now()); S.series = []; persist(); render(); }
function findAgain() { S.boxes = null; S.misses = 0; S.scanStep = 0; S.part = null; lastScan = 0; S.status = "Looking for the status bar…"; render(); }
function popOut() { const w = window.open("/hub/vitals-overlay.html", "vitals-overlay", "popup,width=960,height=540"); if (!w) { S.error = "The pop-up was blocked. Allow pop-ups for this page."; render(); } }
function csv() {
  const rows = ["seconds,gained_exp"].concat(tracker.snapshot().samples.map((p, i, a) => `${Math.round((p.t - a[0].t) / 1000)},${p.g}`));
  const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" })), a = document.createElement("a"); a.href = url; a.download = "exp-session.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- drawing
/** A number in the game's own pixel font, whole-number scale, no smoothing. */
function sprite(text, fontName, scale) {
  const f = fonts?.fonts?.[fontName];
  const paint = (cv) => {
    if (!cv || !f?.img) return; const by = new Map(f.glyphs.map((g) => [g.ch, g])); let w = 0; for (const c of text) w += by.get(c)?.w || 0;
    cv.width = Math.max(1, w * scale); cv.height = f.height * scale; const cx = cv.getContext("2d"); cx.imageSmoothingEnabled = false; cx.clearRect(0, 0, cv.width, cv.height);
    /* a glyph's picture sits at the top of its cell in the atlas; oy is where the game puts it */ let x = 0; for (const c of text) { const g = by.get(c); if (!g) continue; cx.drawImage(f.img, g.atlasX, 0, g.w, g.h, x * scale, (g.oy || 0) * scale, g.w * scale, g.h * scale); x += g.w; }
  };
  return html`<canvas class="sprite" role="img" aria-label=${text} ${ref(paint)}></canvas>`;
}
const num = (n) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));
function bar(kind, name, cur, max, pct, font) {
  const p = pct ?? (max ? (cur / max) * 100 : 0), text = max != null ? `${cur}/${max}` : `${cur}`;
  return html`<div class="bar bar--${kind}"><div class="bar__top"><span class="bar__name">${name}</span>
    ${S.sprites && fonts ? sprite(text, font, 2) : html`<span class="num">${max != null ? `${num(cur)} / ${num(max)}` : num(cur)}</span>`}
    <span class="num">${p.toFixed(max != null ? 0 : 2)}%</span></div>
    <div class="bar__track" role="progressbar" aria-label=${name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(p)}><div class="bar__fill" ${sty(`width:100%;transform:scaleX(${Math.min(1, p / 100)})`)}></div></div></div>`;
}
function spark() {
  const a = S.series; if (a.length < 2) return html`<p class="note">The chart starts once EXP has changed.</p>`;
  const t0 = a[0].t, tn = a[a.length - 1].t - t0 || 1, gm = a[a.length - 1].g || 1;
  const d = a.map((p, i) => `${i ? "L" : "M"}${(((p.t - t0) / tn) * 300).toFixed(1)} ${(58 - (p.g / gm) * 54).toFixed(1)}`).join("");
  return html`<svg class="spark" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="EXP gained over the session">${svg`<path d=${d}></path>`}</svg>`;
}
function preview() {
  const paint = (cv) => { if (!cv || !lastGrab) return; const c = cap.canvas; cv.width = c.width; cv.height = c.height; const cx = cv.getContext("2d"); cx.imageSmoothingEnabled = false; cx.drawImage(c, 0, 0);
    cx.lineWidth = 1; for (const [k, col] of [["hp", "#e5484d"], ["mp", "#3b82f6"], ["exp", "#e8b930"]]) { const b = S.boxes?.[k]?.box; if (b) { cx.strokeStyle = col; cx.strokeRect(b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3); } } };
  return html`<div class="prev"><canvas aria-label="The part of the screen being read" ${ref(paint)}></canvas><p class="note">Coloured boxes show where HP, MP and EXP were found.</p></div>`;
}
// ---- choosing where HP, MP and EXP are read (drag a box on the picture of the whole window)
let areaCv = null, dragA = null;
const rectOf = (a, w, h) => ({ x: a.x * w, y: a.y * h, w: a.w * w, h: a.h * h });
function paintAreas(cv) {
  areaCv = cv; if (!cv) return; const full = cap.full(); if (!full) return;
  cv.width = full.width; cv.height = full.height; const cx = cv.getContext("2d"); cx.drawImage(full, 0, 0);
  cx.lineWidth = Math.max(2, Math.round(full.width / 400));
  for (const [k, col] of [["vitals", "#f0952e"], ["exp", "#e8b930"]]) { const a = dragA && S.pick === k ? dragA : S.areas[k]; if (!a) continue; const r = rectOf(a, full.width, full.height); cx.strokeStyle = col; cx.setLineDash(dragA && S.pick === k ? [8, 6] : []); cx.strokeRect(r.x, r.y, r.w, r.h); cx.fillStyle = col; cx.font = Math.round(full.width / 70) + "px sans-serif"; cx.fillText(k === "vitals" ? "HP and MP" : "EXP", r.x + 4, r.y - 4); }
}
const at = (e) => { const r = /** @type {HTMLElement} */ (e.currentTarget).getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
function pickArea(k) { S.pick = k; dragA = null; render(); }
function clearAreas() { S.areas = { vitals: null, exp: null }; S.pick = null; saveAreas(); findAgain(); }
function areasCard() {
  const down = (e) => { if (!S.pick) return; const p = at(e); dragA = { x: p.x, y: p.y, w: 0, h: 0, ox: p.x, oy: p.y }; /** @type {any} */ (e.currentTarget).setPointerCapture(e.pointerId); };
  const move = (e) => { if (!dragA) return; const p = at(e); dragA = { ...dragA, x: Math.min(p.x, dragA.ox), y: Math.min(p.y, dragA.oy), w: Math.abs(p.x - dragA.ox), h: Math.abs(p.y - dragA.oy) }; paintAreas(areaCv); };
  const up = () => { if (!dragA) return; const a = dragA; dragA = null; if (a.w > 0.01 && a.h > 0.01 && S.pick) { S.areas[S.pick] = { x: a.x, y: a.y, w: a.w, h: a.h }; saveAreas(); S.pick = null; findAgain(); } else render(); };
  return html`<section class="tile-surface" data-bento-def="1" aria-label="Where HP, MP and EXP are read"><div class="row"><h2>Where to read</h2><div class="row">
      <button @click=${() => pickArea("vitals")} ?aria-pressed=${S.pick === "vitals"}>${S.areas.vitals ? "Move" : "Set"} the HP and MP area</button>
      <button @click=${() => pickArea("exp")} ?aria-pressed=${S.pick === "exp"}>${S.areas.exp ? "Move" : "Set"} the EXP area</button>
      <button @click=${clearAreas} ?disabled=${!S.areas.vitals && !S.areas.exp}>Back to automatic</button></div></div>
    <p class="note">${S.pick ? "Drag a box around the " + (S.pick === "vitals" ? "HP and MP numbers" : "EXP number and percentage") + " on the picture." : "The whole window, once a second at full size. Orange is where HP and MP are read, yellow where EXP is read; nothing set means the status bar is found by itself."}</p>
    <canvas class="areas" aria-label="Whole game window: drag to choose an area" ${ref(paintAreas)} @pointerdown=${down} @pointermove=${move} @pointerup=${up}></canvas></section>`;
}
function view() {
  const st = S.stats, live = cap.active;
  const top = html`<section class="tile-surface" data-bento-def="1"><div class="row"><div><span class="dot ${S.boxes ? "on" : live ? "warn" : ""}"></span><span role="status">${S.status}</span>
      ${S.size ? html`<span class="note"> · ${S.size.w}×${S.size.h}${S.scanMs != null ? ` · scan ${S.scanMs.toFixed(0)} ms` : ""}${S.readMs != null ? ` · read ${S.readMs.toFixed(0)} ms` : ""}</span>` : nothing}</div>
    <div class="row">${live ? html`<button @click=${findAgain}>Find again</button><button @click=${stop}>Stop sharing</button>` : html`<button class="primary" @click=${share} ?disabled=${!S.ready}>Share the game window</button>`}</div></div>
    ${S.error ? html`<p class="err" role="alert">${S.error}</p>` : nothing}</section>`;
  if (!live && !S.hp && !S.mp && !S.exp && !(st && st.gained)) return html`${top}<section class="tile-surface empty" data-bento-def="1"><h2>Nothing is being read yet</h2><p class="note">Press “Share the game window”, pick the MapleStory window, and make sure the bottom status bar is visible. The page finds HP, MP and EXP by itself.</p></section>`;
  return html`${top}
  <section class="tile-surface" data-bento-def="1" aria-label="HP, MP and EXP">
    ${S.hp ? bar("hp", "HP", S.hp.cur, S.hp.max, null, "mainbar-gauge") : nothing}
    ${S.mp ? bar("mp", "MP", S.mp.cur, S.mp.max, null, "mainbar-gauge") : nothing}
    ${S.exp ? bar("xp", "EXP", S.exp.cur, null, S.exp.pct, "mainbar-exp") : html`<p class="note">EXP not found yet.</p>`}
    <label class="opt"><input type="checkbox" .checked=${S.sprites} @change=${(e) => { S.sprites = /** @type {any} */ (e.target).checked; H.setVitals({ sprites: S.sprites }); persist(); render(); }}> Show numbers in the game's font</label>
  </section>
  <section class="tile-surface" data-bento-def="1" aria-label="EXP rate"><div class="row"><h2>EXP rate</h2><div class="row">
      <label class="opt">Rate over <select @change=${(e) => { S.windowMs = +/** @type {any} */ (e.target).value; tracker.setWindow(S.windowMs); H.setVitals({ windowMs: S.windowMs }); persist(); everySecond(); }}>${WINDOWS.map(([v, n]) => html`<option value=${v} ?selected=${v === S.windowMs}>${n}</option>`)}</select></label>
      <button @click=${popOut} title="A small always-readable window with HP, MP, EXP and the rate. Keep this page open: it feeds the overlay.">Open overlay</button><button @click=${csv} ?disabled=${!st || !st.gained}>Export CSV</button></div></div>
    <dl class="stats" aria-live="polite">
      <div><dt>Per hour</dt><dd>${short(st?.perHour)}<br><small>session ${short(st?.perHourSession)}</small></dd></div>
      <div><dt>Time to level</dt><dd>${duration(st?.etaMs)}<br><small>${st?.etaAt ? "at " + new Date(st.etaAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "needs a minute of data"}</small></dd></div>
      <div><dt>Gained</dt><dd>${num(st?.gained)}<br><small>in ${duration(st?.elapsedMs)}</small></dd></div>
      <div><dt>Left in level</dt><dd>${num(st?.remaining)}<br><small>of ${num(st?.levelSize)}</small></dd></div>
      <div><dt>Level-ups</dt><dd>${st?.levelUps ?? 0}</dd></div>
      <div><dt>Lost (deaths)</dt><dd>${num(st?.lost)}</dd></div>
    </dl>${spark()}</section>
  ${live ? html`<section class="tile-surface" data-bento-def="1"><h2>What is being read</h2>${preview()}</section>${areasCard()}` : nothing}`;
}
let app = null;
/** What the host page gives this reader: its share request, the saved options and who wants to know the latest numbers. */
/** @type {{ requestShare: (...a: any[]) => any, requestStop: (...a: any[]) => any, setVitals: (v?: any) => void, vitals: () => any, onReading: (r?: any, now?: number) => void, onTick: (r?: any, now?: number) => void, [k: string]: any }} */
let H = { requestShare() {}, requestStop() {}, setVitals() {}, onTick() {}, vitals: () => ({ windowMs: 300_000, sprites: true }), onReading() {} };
export function mountVitals(root, hooks) {
  H = { ...H, ...hooks }; app = root;
  const o = H.vitals(); S.windowMs = o.windowMs === 300_000 ? 0 : o.windowMs;   // the old 5 min default becomes the whole session S.sprites = o.sprites; tracker.setWindow(S.windowMs);
  boot(); render();
  let stopStep = () => {}; onFps((fps) => { stopStep(); stopStep = ticker(step, periodMs(fps)); S.fps = fps; });   // the reading follows the parse rate (1 to 10 a second), restarted when it changes
  ticker(everySecond, 1000);
}
function render() { if (app) draw(view(), app); }

