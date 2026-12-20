// old browser keys (msc.buffWatch.*) are copied once to the new names (msc.mwatch.*); the old ones stay, so nothing is lost
try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (k.startsWith("msc.buffWatch.")) { const n = "msc.mwatch." + k.slice(14); if (localStorage.getItem(n) === null) localStorage.setItem(n, localStorage.getItem(k) || ""); } } } catch { /* storage blocked: the page runs without it */ }
import { initShell } from "/shared/js/shell.mjs";
import { html, draw as litRender } from "/shared/js/view.mjs";
import { DEFAULT, EFFECTS, ANIMS, upgrade, render } from "/hub/overlay-render.mjs";
const EMBED = new URLSearchParams(location.search).has("embed");
if (EMBED) { document.documentElement.classList.add("embed"); try { const t = parent.document.documentElement; for (const a of ["data-theme", "data-shape"]) if (t.getAttribute(a)) document.documentElement.setAttribute(a, t.getAttribute(a)); } catch {} }
else initShell({ appId: "buffs", defaultNav: "left", defaultShape: "soft", footer: { about: "Designs the recast alert MWatch draws over your MapleStory window. It draws only in its own window; nothing is sent to the game." } });

/** @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id);
const BASE = ["text", "font", "weight", "size", "color", "opacity", "effect", "effectColor", "effectW", "x", "y", "anim", "speed", "show", "layout", "textDx", "textDy"];
const TOK = [...["buff", "key"].flatMap((p) => ["mode", "color", "weight", "scale", "italic", "dx", "dy"].map((f) => [p, f])), ["icon", "scale"], ["icon", "dx"], ["icon", "dy"]];
let D = structuredClone(DEFAULT);
const values = { buff: "Buff", key: "?", iconImg: null };
// the buffs of the active Maple Watch preset: the preview (and the live alert) use their real names and pictures
let PRESET_BUFFS = [];
function loadBuffs() {
  try { const st = JSON.parse(localStorage.getItem("msc.mwatch.v5") || "{}"); const p = (st.presets || []).find((x) => x.id === st.active) || (st.presets || [])[0]; PRESET_BUFFS = (p?.buffs || []).filter((b) => b.name); } catch { PRESET_BUFFS = []; }
  const sel = $("pvBuff"), cur = sel.value;
  litRender(PRESET_BUFFS.length ? PRESET_BUFFS.map((b, i) => html`<option value=${i}>${b.name}</option>`) : html`<option value="">(no buffs in the preset)</option>`, sel);
  if (cur && sel.querySelector(`option[value="${cur}"]`)) sel.value = cur;
  pickBuff();
}
function pickBuff() {
  const b = PRESET_BUFFS[Number($("pvBuff").value) || 0];
  values.buff = b?.name || "Buff"; values.iconSrc = b?.icon ? "/api/icon?src=" + encodeURIComponent(b.icon) : b?.full || "";   // the base icon, served by the hub (same origin, so it draws)
  // each buff its own hotkey (none set: "?"), never the one of the buff shown before
  if (b) values.key = !b.hotkey ? "?" : b.hotkey === " " ? "Space" : b.hotkey;
  if (values.iconSrc) { const im = new Image(); im.crossOrigin = "anonymous"; im.src = values.iconSrc; values.iconImg = im; } else values.iconImg = null;
  changed();
}
try { const c = JSON.parse(localStorage.getItem("msc.mwatch.recCfg.v1") || "{}"); if (c.key && !PRESET_BUFFS.length) values.key = c.key === " " ? "Space" : c.key; } catch {}
addEventListener("storage", (e) => { if (e.key === "msc.mwatch.v5") loadBuffs(); });

// ---- form <-> design ----
function toForm() {
  for (const k of BASE) $(k).value = D[k] ?? (k === "layout" ? "row" : 0);
  for (const [p, f] of TOK) { const el = $(`t_${p}_${f}`); if (el.type === "checkbox") el.checked = !!D.tokens[p][f]; else el.value = D.tokens[p][f] ?? (f === "mode" ? "text" : 0); }
}
function fromForm() {
  for (const k of BASE) D[k] = ["text", "font", "color", "effect", "effectColor", "anim", "layout"].includes(k) ? $(k).value : Number($(k).value);
  for (const [p, f] of TOK) { const el = $(`t_${p}_${f}`); D.tokens[p][f] = el.type === "checkbox" ? el.checked : f === "color" || f === "mode" ? el.value : Number(el.value); }
}

// ---- undo / redo ----
const past = [], future = [];
let lastSnap = "";
function commit() { const s = JSON.stringify(D); if (s === lastSnap) return; if (lastSnap) past.push(lastSnap); if (past.length > 100) past.shift(); future.length = 0; lastSnap = s; changed(); }
function restore(s) { D = JSON.parse(s); lastSnap = s; toForm(); changed(); }
$("undo").onclick = () => { if (past.length) { future.push(lastSnap); restore(past.pop()); hud("Undo"); } };
$("redo").onclick = () => { if (future.length) { past.push(lastSnap); restore(future.pop()); hud("Redo"); } };

// ---- canvas: the stage is the game window at 1920x1080, drawn by the same code MWatch uses ----
const cv = $("cv"), ctx = cv.getContext("2d"), stage = $("stage");
let boxes = [], t0 = performance.now(), guides = { x: false, y: false };
function size() { const r = stage.getBoundingClientRect(), dpr = devicePixelRatio || 1; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
new ResizeObserver(size).observe(stage); size();
function frame(now) {
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#1b2a3a"); g.addColorStop(1, "#0b1017"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // centre guides: shown while dragging; bright when the text sits on them
  if (dragging) for (const [axis, on] of [["x", guides.x], ["y", guides.y]]) {
    ctx.save(); ctx.strokeStyle = on ? "#3ad1ff" : "#ffffff22"; ctx.lineWidth = on ? 2 : 1; ctx.setLineDash(on ? [] : [6, 6]); ctx.beginPath();
    if (axis === "x") { ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); } else { ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); } ctx.stroke(); ctx.restore();
  }
  const t = $("animOn").checked ? (now - t0) / 1000 : 0;
  boxes = render(ctx, W, H, D, values, t);
  if (hover && !dragging) { const b = boxes.find((x) => x.part === hover); if (b) { ctx.save(); ctx.strokeStyle = "#ffffff55"; ctx.setLineDash([4, 4]); ctx.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6); ctx.restore(); } }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- feedback ----
let hudTimer;
function hud(text) { const h = $("hud"); h.textContent = text; h.classList.add("on"); clearTimeout(hudTimer); hudTimer = setTimeout(() => h.classList.remove("on"), 1200); }

// ---- pointer on the stage ----
const at = (e) => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
const hit = (p) => boxes.find((b) => p.x >= b.x - 4 && p.x <= b.x + b.w + 4 && p.y >= b.y && p.y <= b.y + b.h)?.part || null;
const onText = (p) => !!hit(p);
let dragging = null, hover = null, moved = false;
const SNAP = 1.2, RELEASE = 2.4;   // % : snaps within 1.2, lets go after 2.4 (it "sticks" a little)
stage.addEventListener("pointermove", (e) => {
  const p = at(e);
  if (!dragging) { hover = hit(p); stage.style.cursor = hover ? "grab" : ""; return; }
  moved = true;
  let nx = dragging.x0 + (p.x - dragging.px) / cv.width * 100, ny = dragging.y0 + (p.y - dragging.py) / cv.height * 100;
  const sx = Math.abs(nx - 50) < (guides.x ? RELEASE : SNAP), sy = Math.abs(ny - 50) < (guides.y ? RELEASE : SNAP);
  if (sx && !guides.x) hud("Centred across"); if (sy && !guides.y) hud("Centred down");
  guides = { x: sx, y: sy };
  D.x = Math.round((sx ? 50 : Math.min(100, Math.max(0, nx))) * 10) / 10; D.y = Math.round((sy ? 50 : Math.min(100, Math.max(0, ny))) * 10) / 10;
  $("x").value = D.x; $("y").value = D.y; changed(false);
});
stage.addEventListener("pointerdown", (e) => {
  const p = at(e); stage.focus();
  if (e.button === 1) { e.preventDefault(); D.anim = ANIMS[(ANIMS.indexOf(D.anim) + 1) % ANIMS.length]; toForm(); t0 = performance.now(); commit(); hud("Animation: " + D.anim); return; }
  if (e.button !== 0 || !onText(p)) return;
  stage.setPointerCapture(e.pointerId); dragging = { px: p.x, py: p.y, x0: D.x, y0: D.y, part: hit(p) }; moved = false; stage.classList.add("dragging");
});
stage.addEventListener("pointerup", (e) => {
  if (!dragging) return;
  const d = dragging; dragging = null; stage.classList.remove("dragging"); guides = { x: false, y: false };
  if (moved) { commit(); return; }
  if (e.altKey) { D.effect = EFFECTS[(EFFECTS.indexOf(D.effect) + 1) % EFFECTS.length]; toForm(); commit(); hud("Effect: " + D.effect); return; }
  // a click without moving: bold on / off for that part
  if (d.part === "text") { D.weight = D.weight >= 700 ? 400 : 700; hud(D.weight >= 700 ? "Text: bold" : "Text: normal"); }
  else { const t = D.tokens[d.part]; t.weight = t.weight >= 700 ? 400 : 700; hud(`{${d.part}}: ${t.weight >= 700 ? "bold" : "normal"}`); }
  toForm(); commit();
});
stage.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });
stage.addEventListener("contextmenu", (e) => {
  e.preventDefault(); const part = hit(at(e)) || "text";
  const pk = $("picker"), r = stage.getBoundingClientRect(); pk.style.left = (e.clientX - r.left) + "px"; pk.style.top = (e.clientY - r.top) + "px";
  pk.value = part === "text" ? D.color : (D.tokens[part]?.color || "#ffffff");
  pk.oninput = () => { if (part === "text") D.color = pk.value; else D.tokens[part].color = pk.value; toForm(); changed(false); };
  pk.onchange = () => { commit(); hud(`${part === "text" ? "Text" : "{" + part + "}"} colour ${pk.value}`); };
  try { pk.showPicker(); } catch { pk.click(); }
});
stage.addEventListener("dblclick", (e) => {
  if (!onText(at(e))) return;
  const v = prompt("Alert text. Use {buff} and {key}.", D.text); if (v != null && v.trim()) { D.text = v.trim().slice(0, 120); toForm(); commit(); }
});
stage.addEventListener("wheel", (e) => {
  const p = at(e); if (!onText(p) && !e.shiftKey && !e.ctrlKey) return;
  e.preventDefault();
  // one step per wheel notch (100 units), however finely the mouse or touchpad reports it
  wheelAcc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  if (Math.abs(wheelAcc) < 100) return;
  const up = wheelAcc < 0 ? 1 : -1; wheelAcc = 0;
  if (e.ctrlKey) { D.opacity = Math.min(100, Math.max(10, D.opacity + up * 5)); hud(`Opacity ${D.opacity}%`); }
  else if (e.shiftKey) { D.effectW = Math.min(12, Math.max(0, D.effectW + up * 0.5)); hud(`Effect width ${D.effectW}px`); }
  else { D.size = Math.min(12, Math.max(1, Math.round((D.size + up * 0.25) * 100) / 100)); hud(`Size ${D.size}%`); }
  toForm(); clearTimeout(wheelCommit); wheelCommit = setTimeout(commit, 400); changed(false);
}, { passive: false });
let wheelCommit, wheelAcc = 0;
stage.addEventListener("keydown", (e) => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (d) { e.preventDefault(); const s = e.shiftKey ? 2.5 : 0.5; D.x = Math.min(100, Math.max(0, D.x + d[0] * s)); D.y = Math.min(100, Math.max(0, D.y + d[1] * s)); toForm(); commit(); hud(`${D.x}% · ${D.y}%`); }
});
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || /** @type {any} */ (e.target).matches("input[type=text], input:not([type])")) return;
  if (e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); $("undo").click(); }
  if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) { e.preventDefault(); $("redo").click(); }
});

// ---- form controls ----
$("pvBuff").addEventListener("change", pickBuff);
document.querySelectorAll("main input:not(#picker):not(#live):not(#animOn), main select:not(#pvBuff)").forEach((el) => {
  el.addEventListener("input", () => { fromForm(); changed(false); });
  el.addEventListener("change", () => { fromForm(); if (el.id === "anim") t0 = performance.now(); commit(); });
});

// ---- live on the game window (through MWatch) ----
let liveTimer, livePending = false;
// every change is saved at once (no Save button needed) and sent live to the overlay on the game
let saveTimer, loaded = false;
function autosave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => fetch("/api/overlay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ design: D }) }).then((r) => { $("msg").textContent = r.ok ? "Saved" : "Not saved"; }).catch(() => { $("msg").textContent = "Not saved: the hub is not running"; }), 300); }
function changed(isCommit = true) { if (loaded) autosave(); if (!$("live").checked || !shown) return; if (liveTimer) { livePending = true; return; } sendLive(); liveTimer = setTimeout(() => { liveTimer = null; if (livePending) { livePending = false; sendLive(); } }, 80); }
function sendLive(on = $("live").checked && shown) {
  // no keepalive here: keepalive requests are capped at 64 KB in flight, and with a picture in them updates silently stopped
  const body = JSON.stringify({ on, design: D, buff: values.buff, key: values.key, icon: values.iconSrc ? new URL(values.iconSrc, location.href).href : "" });
  if (!on) { navigator.sendBeacon?.("/api/overlay/live", new Blob([body], { type: "application/json" })); return; }
  fetch("/api/overlay/live", { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => {});
}
$("live").addEventListener("change", () => { sendLive(); hud($("live").checked ? "Live on the game window" : "Live preview off"); });
addEventListener("pagehide", () => sendLive(false));
let shown = true;   // in the Maple Watch page the parent says when the tab is hidden
document.addEventListener("visibilitychange", () => { if (document.hidden) sendLive(false); else if ($("live").checked && shown) sendLive(true); });
addEventListener("message", (e) => { if (e.origin !== location.origin || e.data?.designVisible == null) return; shown = e.data.designVisible; if (shown) loadBuffs(); sendLive(shown && $("live").checked); });
if (EMBED) new ResizeObserver(() => parent.postMessage({ frameHeight: document.documentElement.scrollHeight }, location.origin)).observe(document.body);

// ---- load / save ----
async function load() {
  try { const j = await (await fetch("/api/overlay")).json(); D = upgrade(j.design); } catch { D = upgrade(null); $("msg").textContent = "The hub is not running: the design stays on this page."; }
  toForm(); lastSnap = JSON.stringify(D); changed(); loaded = true;
}
$("save").hidden = true;
$("save").addEventListener("click", async () => {
  $("msg").textContent = "Saving…";
  try {
    const r = await fetch("/api/overlay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ design: D }) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    $("msg").textContent = "Saved. MWatch uses it for every alert."; hud("Saved");
  } catch (e) { $("msg").textContent = "Not saved: " + e.message; }
});
$("reset").addEventListener("click", () => { D = structuredClone(DEFAULT); toForm(); commit(); hud("Reset to the default design"); });
loadBuffs();
load();
