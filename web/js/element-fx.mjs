// Effects of one element, SEPARATE from its text, icon and key (docs/OVERLAY-UX.md section 8): glow and outline for the whole element, and the start,
// main and finish animation with speed and intensity. The preview is a locked-aspect frame (never squeezed) with Play start / Play finish / Loop / Slow;
// the bob really moves (element-anim). The same renderer as the screen draws it, one element alone in the middle.
import { html, nothing } from "/shared/js/view.mjs";
import { mountAspectFrame } from "/shared/js/aspect-frame.mjs";
import { renderDocument } from "/hub/overlay-element.mjs";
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
/** The live preview of the selected element. Returns { view(), mount(host), refresh(), destroy() }; `getEl` gives the current element, `getDoc` the document, `values` the numbers. */
export function createFxPreview({ getEl, getDoc, values, aspect }) {
  const hostEl = document.createElement("div"); hostEl.className = "ui-aspect-host";
  let af = /** @type {any} */ (null), cv = /** @type {HTMLCanvasElement | null} */ (null), ph = { phase: "idle", at: 0 };
  const dur = () => { const a = getEl()?.fx.anim; return { start: (a?.start.ms ?? 200) / 1000, main: 2 / Math.max(0.1, a?.main.speed ?? 1), finish: (a?.finish.ms ?? 200) / 1000 }; };
  function draw(w, h) {
    const e = getEl(), c = cv?.getContext("2d"); if (!e || !c || !cv) return; const d = getDoc(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const a = e.fx.anim, solo = { ...d, groups: d.groups.map((g) => (g.id === e.group ? { ...g, mode: "individual" } : g)), elements: [{ ...e, on: true, place: { anchor: "middle-center", dx: 0, dy: 0 } }] };
    const st = a.start.ms, main = dur().main * 1000, fin = ph.phase === "finish";
    const age = ph.phase === "start" ? ph.at * 1000 : ph.phase === "main" ? st + ph.at * 1000 : fin ? st + main + ph.at * 1000 : st + 200;
    renderDocument(c, w, h, solo, values(), { t: age, t0: { [e.id]: 0 }, finishAt: fin ? { [e.id]: st + main } : {}, reducedMotion: false });
  }
  return {
    view: () => html`<div class="ui-fxprev">${hostEl}
      <div class="ui-aspect-tools" role="group" aria-label="Preview controls">
        <button class="btn" type="button" @click=${() => af?.play("start")}>Play start</button><button class="btn" type="button" @click=${() => af?.play("finish")}>Play finish</button>
        <button class="btn" type="button" @click=${() => af?.play("loop")}>Loop</button><label class="opt"><input type="checkbox" @change=${(ev) => af?.slow(ev.target.checked)}> Slow</label></div></div>`,
    mount() {
      if (af || !hostEl.isConnected) return; const host = hostEl; cv = document.createElement("canvas"); cv.className = "ui-canvas__layer";
      af = mountAspectFrame(host, { aspect, label: "Effect preview", durations: dur, onFrame: ({ ctx, phase, at }) => { ph = { phase, at }; const fr = hostEl.querySelector(".ui-aspect-frame"); if (cv && fr && !cv.parentNode) fr.append(cv); draw(ctx.w, ctx.h); } });
      af.play("loop");
    },
    refresh() { if (af) { const s = af.frame.getBoundingClientRect(); draw(s.width, s.height); } },
    destroy() { af?.destroy(); af = null; },
  };
}
