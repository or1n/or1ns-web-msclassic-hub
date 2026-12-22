// Effects of one element, SEPARATE from its text, icon and key (docs/OVERLAY-UX.md section 8): glow and outline for the whole element, and the start,
// main and finish animation with speed and intensity;
// the main preview plays them (elements-tab).
import { html, nothing } from "/shared/js/view.mjs";
import { ANIM_START, ANIM_MAIN, ANIM_FINISH } from "/formulas/overlay-v4.mjs";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const opts = (l) => l.map((s) => [s, cap(s)]);
export function fxBasic(k) {
  const e = k.el(); if (!e) return nothing; const f = e.fx;
  return html`${k.chk("Glow", "fx.glow.on")}${f.glow.on ? html`${k.col("Glow colour", "fx.glow.color")}${k.num("Glow strength", "fx.glow.strength", 0, 100, 1, "%")}` : nothing}
    ${k.chk("Outline", "fx.outline.on")}${f.outline.on ? html`${k.col("Outline colour", "fx.outline.color")}${k.num("Outline width", "fx.outline.width", 0, 20, 0.5, "px")}` : nothing}
    ${k.sel("When it appears", "fx.anim.start.kind", opts(ANIM_START))}${k.sel("While it shows", "fx.anim.main.kind", opts(ANIM_MAIN))}${k.sel("When it leaves", "fx.anim.finish.kind", opts(ANIM_FINISH))}`;
}
export function fxAdvanced(k) {
  const e = k.el(); if (!e) return nothing;
  return html`${k.num("Opacity", "fx.opacity", 0, 1, 0.05)}${k.num("Appear time", "fx.anim.start.ms", 0, 5000, 10, "ms")}${k.num("Loop speed", "fx.anim.main.speed", 0.1, 10, 0.1, "x")}${k.num("Loop intensity", "fx.anim.main.intensity", 0, 100, 1, "%")}${k.num("Leave time", "fx.anim.finish.ms", 0, 5000, 10, "ms")}`;
}
