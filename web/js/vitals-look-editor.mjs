// The Look card of a Vitals panel: a preset (game, compact, minimal, top strip, outline only) writes every field; editing any field makes the preset "custom".
// Options, ranges, labels and presets come from formulas/vitals-look.json (one source with the renderer and MWatch). Frame, outline, gradient, where the label,
// value and percent sit, their sizes (whole multiples of the game's pixels), bar height, gap, stripes.
import { html, nothing } from "/shared/js/view.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { LOOK, normalizeLook, presetLook } from "/formulas/vitals-look.mjs";

const L = LOOK.labels, E = LOOK.enums, R = LOOK.ranges, D = LOOK.defaults;
const ENUM_LABEL = { off: "Transparent (no background)", panel: "Solid dark panel", top: "Solid gradient, black at the top", white: "MapleStory white", inside: "Inside the bar", above: "Above", left: "Left", right: "Right", top2: "Top", beside: "Beside", hidden: "Hidden" };
const word = (key, v) => (key === "percentPos" && v === "top" ? "At the top" : ENUM_LABEL[v] || v);
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
export function lookCard(k) {
  const e = k.el(); if (!e || e.kind !== "panel" || !["hp", "mp", "exp", "details", "map"].some((p) => e.show?.[p])) return nothing;
  const look = normalizeLook(e.look), set = (patch) => k.edit("look", (x) => { x.look = { ...normalizeLook(x.look), ...patch, preset: "custom" }; });
  const sel = (key, list) => html`<label class="field">${L[key]}<select class="select" @change=${(ev) => set({ [key]: ev.target.value })}>${list.map((v) => html`<option value=${v} ?selected=${look[key] === v}>${word(key, v)}</option>`)}</select></label>`;
  const chk = (key) => html`<label class="opt"><input type="checkbox" .checked=${!!look[key]} @change=${(ev) => set({ [key]: ev.target.checked })}> ${L[key]}</label>`;
  const num = (key, step = 1) => fieldRow({ label: L[key], value: look[key], def: D[key], min: R[key][0], max: R[key][1], step, unit: key === "gap" ? "game px" : "x", id: `look-${e.id}-${key}`, onChange: (v) => set({ [key]: Math.round(v) }) });
  return html`<label class="field">Preset<select class="select" @change=${(ev) => k.edit("look preset", (x) => { x.look = presetLook(ev.target.value); })}>
      ${E.preset.map((p) => html`<option value=${p} ?selected=${look.preset === p}>${L.preset[p]}</option>`)}</select></label>
    ${chk("frame")}${chk("outline")}${chk("stripes")}${sel("gradient", E.gradient)}${sel("labelPos", E.labelPos)}${sel("valuePos", E.valuePos)}${sel("percentPos", E.percentPos)}
    ${num("labelSize")}${num("valueSize")}${num("barHeight")}${num("gap")}`;
}
