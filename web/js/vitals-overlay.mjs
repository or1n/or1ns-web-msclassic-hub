// The overlay as a window of its own (pop-out, or a window capture). It reads what the Vitals page publishes (/api/vitals/state) and the saved design (/api/vitals/layout),
// and fills the whole window: the design's anchors are relative to this window. Address options: bg=dark (a solid background), sprites=0 (plain numbers).
import { draw } from "/shared/js/view.mjs";
import { normalize } from "/formulas/vitals-layout.mjs";
import { hudView, loadFonts } from "/hub/js/vitals-hud.mjs";

const q = new URLSearchParams(location.search), sprites = q.get("sprites") !== "0";
if (q.get("bg") === "dark") document.body.classList.add("dark");
const host = document.getElementById("ov"), demo = q.get("demo") === "1";
// ?demo=1 shows fixed sample numbers (for screenshots and design checks)
const DEMO = { sharing: true, level: 64, age: 0, hp: { cur: 3120, max: 4250, pct: 73 }, mp: { cur: 910, max: 1480, pct: 61 }, exp: { cur: 1843920, pct: 42.17 }, stats: { perHour: 1250000, etaMs: 5400000, gained: 312000, remaining: 2527000, levelUps: 0, elapsedMs: 900000 } };
let buffs = null, state = null, layout = normalize({}), fonts = null, fails = 0, rev = -1;

const render = () => {
  const live = state && state.sharing && state.age < 5000 && (state.hp || state.mp || state.exp);
  const win = { w: innerWidth, h: innerHeight };
  draw(live ? hudView(layout, state, win, { fonts, sprites, buffs }) : hudView(layout, { stats: {} }, win, { fonts, sprites }), host);
};
async function poll() {
  if (demo) { state = DEMO; render(); return; }
  try { const r = await fetch("/api/vitals/state", { cache: "no-store" }); if (r.ok) { state = await r.json(); fails = 0; } else fails++; } catch { fails++; }
  if (fails > 3) state = null;
  render();
}
/** The running buffs change slowly: read ten times a second like the numbers. */
async function pollBuffs() { if (demo) return; try { const r = await fetch("/api/mwatch/state", { cache: "no-store" }); const j = r.ok ? await r.json() : null; buffs = j && j.sharing && j.age < 8000 ? j.buffs : null; } catch { buffs = null; } }
// ?look=game|maple|plain in the address previews a look without saving it
async function pollLayout() { if (demo) { layout = normalize({ style: q.get("look") || "game", level: Number(q.get("level")) || 0 }); render(); return; } try { const j = await (await fetch("/api/vitals/layout", { cache: "no-store" })).json(); if (j.layout.rev !== rev) { rev = j.layout.rev; layout = j.layout; const look = new URLSearchParams(location.search).get("look"); if (look) layout = normalize({ ...layout, style: look }); render(); } } catch { /* keeps the last design */ } }
addEventListener("resize", render);
loadFonts().then((f) => { fonts = f; render(); }); render(); setInterval(poll, 100); setInterval(pollBuffs, 100); pollBuffs(); setInterval(pollLayout, 2000); poll(); pollLayout();
