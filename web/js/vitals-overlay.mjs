// A compact HUD for HP, MP and EXP that reads what the Vitals page publishes (/api/vitals/state). Open it as a pop-out window or add it as a window capture.
// Address options: show=hp,mp,exp,rate  scale=1..4  bg=clear|dark  sprites=0|1
import { html, nothing, draw, ref } from "/shared/js/view.mjs";
import { short, duration } from "/formulas/exp.mjs";

const q = new URLSearchParams(location.search), show = new Set((q.get("show") || "hp,mp,exp,rate").split(",")), scale = Math.min(4, Math.max(1, Number(q.get("scale")) || 1));
const useSprites = q.get("sprites") !== "0";
document.documentElement.style.setProperty("--s", String(scale)); if (q.get("bg") === "dark") document.body.classList.add("dark");
const host = document.getElementById("ov");
let state = null, fonts = null, fails = 0;

const imgOf = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
async function loadFonts() { try { const j = await (await fetch("/data/game/vitals-fonts.json")).json(); await Promise.all(Object.values(j.fonts).map(async (f) => { f.img = await imgOf(f.atlas); })); fonts = j.fonts; } catch { fonts = null; } }

/** Text in the game's own pixel font at a whole-number scale (no smoothing). */
function sprite(text, name) {
  const f = fonts?.[name], k = Math.max(1, Math.floor(scale));
  const paint = (cv) => { if (!cv || !f?.img) return; const by = new Map(f.glyphs.map((g) => [g.ch, g])); let w = 0; for (const c of text) w += by.get(c)?.w || 0;
    cv.width = Math.max(1, w * k); cv.height = f.height * k; const cx = cv.getContext("2d"); cx.imageSmoothingEnabled = false; let x = 0;
    for (const c of text) { const g = by.get(c); if (!g) continue; cx.drawImage(f.img, g.atlasX, 0, g.w, g.h, x * k, (g.oy || 0) * k, g.w * k, g.h * k); x += g.w; } };
  return html`<canvas role="img" aria-label=${text} ${ref(paint)}></canvas>`;
}
const fmt = (n) => Math.round(n).toLocaleString("en-US");
function bar(kind, label, cur, max, pct, font) {
  const p = Math.min(100, Math.max(0, pct ?? (max ? (cur / max) * 100 : 0))), t = max != null ? `${cur}/${max}` : `${cur}`;
  return html`<div class="bar ${kind}" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(p)}><i style="transform:scaleX(${p / 100})"></i>
    <span>${useSprites && fonts ? sprite(t, font) : html`<span>${max != null ? `${fmt(cur)} / ${fmt(max)}` : fmt(cur)}</span>`}<span>${p.toFixed(max != null ? 0 : 2)}%</span></span></div>`;
}
function view() {
  if (!state || !state.sharing && !state.hp && !state.mp && !state.exp) return html`<div class="wait">Waiting for the Vitals page to share the game window…</div>`;
  const s = state.stats || {}, stale = state.age > 5000;
  return html`<div class=${stale ? "stale" : ""} style="display:contents">
    ${show.has("hp") && state.hp ? bar("hp", "HP", state.hp.cur, state.hp.max, state.hp.pct, "mainbar-gauge") : nothing}
    ${show.has("mp") && state.mp ? bar("mp", "MP", state.mp.cur, state.mp.max, state.mp.pct, "mainbar-gauge") : nothing}
    ${show.has("exp") && state.exp ? bar("xp", "EXP", state.exp.cur, null, state.exp.pct, "mainbar-exp") : nothing}
    ${show.has("rate") && state.exp ? html`<div class="rate"><div><small>EXP/h</small> <b>${short(s.perHour ?? s.perHourSession)}</b></div><div><small>To level</small> <b>${duration(s.etaMs)}</b></div>
      <div><small>Gained</small> <b>${short(s.gained)}</b></div><div><small>Left</small> <b>${short(s.remaining)}</b></div></div>` : nothing}</div>`;
}
const render = () => draw(view(), host);
async function poll() {
  try { const r = await fetch("/api/vitals/state", { cache: "no-store" }); if (r.ok) { state = await r.json(); fails = 0; } else fails++; } catch { fails++; }
  if (fails > 3) state = null; render();
}
loadFonts().then(render); render(); setInterval(poll, 500); poll();
