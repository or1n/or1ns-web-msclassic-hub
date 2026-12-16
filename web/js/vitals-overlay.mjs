// The overlay as a window of its own (pop-out, or a window capture). It reads what the Vitals page publishes (/api/vitals/state) and the saved design (/api/vitals/layout),
// and fills the whole window: the design's anchors are relative to this window. Address options: bg=dark (a solid background), sprites=0 (plain numbers).
import { draw } from "/shared/js/view.mjs";
import { normalize } from "/formulas/vitals-layout.mjs";
import { hudView, loadFonts } from "/hub/js/vitals-hud.mjs";

const q = new URLSearchParams(location.search), sprites = q.get("sprites") !== "0";
if (q.get("bg") === "dark") document.body.classList.add("dark");
const host = document.getElementById("ov");
let state = null, layout = normalize({}), fonts = null, fails = 0, rev = -1;

const render = () => {
  const live = state && state.sharing && state.age < 5000 && (state.hp || state.mp || state.exp);
  const win = { w: innerWidth, h: innerHeight };
  draw(live ? hudView(layout, state, win, { fonts, sprites }) : hudView(layout, { stats: {} }, win, { fonts, sprites }), host);
};
async function poll() {
  try { const r = await fetch("/api/vitals/state", { cache: "no-store" }); if (r.ok) { state = await r.json(); fails = 0; } else fails++; } catch { fails++; }
  if (fails > 3) state = null; render();
}
// ?look=game|maple|plain in the address previews a look without saving it
async function pollLayout() { try { const j = await (await fetch("/api/vitals/layout", { cache: "no-store" })).json(); if (j.layout.rev !== rev) { rev = j.layout.rev; layout = j.layout; const look = new URLSearchParams(location.search).get("look"); if (look) layout = normalize({ ...layout, style: look }); render(); } } catch { /* keeps the last design */ } }
addEventListener("resize", render);
loadFonts().then((f) => { fonts = f; render(); }); render(); setInterval(poll, 500); setInterval(pollLayout, 2000); poll(); pollLayout();
