// The look cards of the Vitals panel (docs/OVERLAY-LOOK.md): style, text places and sizes, bars and spacing, buffs. Choices are clicked through
// (shared/js/segmented.mjs), numbers step by 0.01. A preset writes every field; editing any field makes the preset "custom".
import { html } from "/shared/js/view.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { segmented, segIcon } from "/shared/js/segmented.mjs";
import { LOOK, normalizeLook, presetLook } from "/formulas/vitals-look.mjs";
import { BAR_STYLES } from "/formulas/overlay-v3.mjs";

const D = () => LOOK.defaults;
const range = (key, lo, hi) => /** @type {any} */ (LOOK.ranges)[key] ?? [lo, hi];
const PRESET = { game: "Game", white: "White", compact: "Compact", minimal: "Minimal", "top-strip": "Top strip", "outline-only": "Outline", custom: "Custom" };
const BACK = { off: "None", panel: "Dark", top: "Gradient", white: "White" };
const BAR = { game: ["Game gauge", [[2, 4, 28, 8, 0.35], [2, 4, 20, 8], [2, 5, 20, 2, 0.6]]], maple: ["Maple gauge", [[1, 2, 30, 12, 0.25], [3, 4, 18, 8]]], plain: ["Plain bar", [[2, 6, 28, 4, 0.35], [2, 6, 18, 4]]] };
const STRIPE = {
  none: ["No 10 % marks", [[2, 4, 28, 8]]],
  soft: ["Soft marks", [[2, 4, 8, 8], [11, 4, 9, 8, 0.7], [21, 4, 9, 8]]],
  line: ["Thin dark lines", [[2, 4, 9, 8], [12, 4, 9, 8], [22, 4, 8, 8]]],
  notch: ["Dark notches, top and bottom", [[2, 4, 9, 3], [12, 4, 9, 3], [22, 4, 8, 3], [2, 7, 28, 2], [2, 9, 9, 3], [12, 9, 9, 3], [22, 9, 8, 3]]],
  tick: ["Light ticks at the bottom", [[2, 4, 28, 4, 0.55], [9, 9, 2, 3], [19, 9, 2, 3]]],
  blocks: ["Segmented blocks", [[2, 4, 5, 8], [9, 4, 5, 8], [16, 4, 5, 8], [23, 4, 5, 8, 0.35]]],
};
// a gauge (faint) with the text (solid) where the place puts it
const PLACE = {
  above: ["Above the bar", [[2, 1, 10, 4], [2, 7, 28, 7, 0.3]]],
  "inside-left": ["Inside, left", [[2, 4, 28, 8, 0.3], [4, 6, 9, 4]]],
  "inside-center": ["Inside, centre", [[2, 4, 28, 8, 0.3], [11, 6, 10, 4]]],
  "inside-right": ["Inside, right", [[2, 4, 28, 8, 0.3], [19, 6, 9, 4]]],
  beside: ["Beside the bar", [[1, 6, 7, 4], [11, 4, 20, 8, 0.3]]],
  hidden: ["Hidden", [[2, 4, 28, 8, 0.3], [9, 7, 14, 2, 0.8]]],
};
const icons = (map) => Object.entries(map).map(([value, [title, r]]) => ({ value, title, icon: segIcon(/** @type {any} */ (r)) }));

/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
function tools(k) {
  const e = k.el(), look = normalizeLook(e.look);
  const set = (patch) => k.edit("look " + Object.keys(patch)[0], (x) => { x.look = { ...normalizeLook(x.look), ...patch, preset: "custom" }; });
  const num = (label, key, lo, hi, unit) => { const [min, max] = range(key, lo, hi); return fieldRow({ label, value: look[key] ?? D()[key] ?? lo, def: D()[key], min, max, step: 0.01, unit, id: `look-${e.id}-${key}`, onChange: (v) => set({ [key]: v }) }); };
  const seg = (label, key, options, showLabel = true) => segmented({ label, value: look[key], options, showLabel, onChange: (v) => set({ [key]: v }) });
  const chk = (label, key) => html`<label class="opt"><input type="checkbox" .checked=${!!look[key]} @change=${(ev) => set({ [key]: ev.target.checked })}> ${label}</label>`;
  return { e, look, num, seg, chk };
}
/** Preset, bar style, 10 % marks, background and frame. */
export function styleCard(k) {
  const t = tools(k);
  return html`${segmented({ label: "Preset", value: t.look.preset, options: LOOK.enums.preset.filter((p) => p !== "custom").map((p) => ({ value: p, title: `${PRESET[p] ?? p} preset: writes every look setting`, text: PRESET[p] ?? p })), onChange: (p) => k.edit("look preset", (x) => { x.look = presetLook(p); }) })}
    <div class="row">${segmented({ label: "Bar style", value: t.e.parts.bar?.style ?? "game", options: BAR_STYLES.map((s) => ({ value: s, title: BAR[s]?.[0] ?? s, icon: segIcon(BAR[s]?.[1] ?? []) })), onChange: (v) => k.setAt("parts.bar.style", v) })}
      ${t.seg("10 % marks", "stripes", icons(STRIPE))}</div>
    <div class="row">${t.seg("Background", "gradient", LOOK.enums.gradient.map((g) => ({ value: g, title: `Background: ${BACK[g] ?? g}`, text: BACK[g] ?? g })))}${t.chk("Frame", "frame")}${t.chk("Outline", "outline")}</div>`;
}
/** Where the name, the value and the percent sit, and how big they are. */
export function textCard(k) {
  const t = tools(k);
  return html`${t.seg("Name (HP / MP / EXP)", "labelPos", icons(PLACE))}${t.seg("Value (current / max)", "valuePos", icons(PLACE))}${t.seg("Percent", "percentPos", icons(PLACE))}
    <div class="ui-fieldgrid">${t.num("Name size", "labelSize", 0.5, 3, "x")}${t.num("Value and percent size", "valueSize", 0.5, 3, "x")}</div>`;
}
/** Sizes of the panel itself. */
export function barsCard(k) {
  const t = tools(k), w = t.e.parts.bar?.w;
  return html`<div class="ui-fieldgrid">${fieldRow({ label: "Panel width", value: typeof w === "number" ? w : 20, def: 20, min: 5, max: 100, step: 0.01, unit: "% screen", id: `e-${t.e.id}-bar-w`, onChange: (v) => k.setAt("parts.bar.w", v) })}
    ${t.num("Bar height", "barHeight", 0.5, 3, "x")}${t.num("Gap", "gap", 0, 8, "px")}${t.e.show?.details || t.e.show?.map ? html`${t.num("Detail row padding", "rowPad", 0, 12, "px")}${t.num("Detail column padding", "colPad", 0, 40, "px")}` : ""}</div>`;
}
/** The buffs row. */
export function buffsCard(k) {
  const t = tools(k);
  return html`<div class="row">${segmented({ label: "Buffs row", value: t.e.buffsAttach, options: [{ value: "above", title: "Buffs above the panel", text: "Above" }, { value: "below", title: "Buffs below the panel", text: "Below" }], onChange: (v) => k.setAt("buffsAttach", v) })}
      ${t.seg("Icon style", "buffStyle", [{ value: "plate", title: "The game's buff slot with its shadow behind each icon", text: "With shadow" }, { value: "icon", title: "The icon only", text: "Icon only" }])}${t.chk("Background", "buffBack")}</div>
    <div class="ui-fieldgrid">${t.num("Icon size", "buffSize", 0.5, 3, "x")}${t.num("Spacing", "buffGap", 0, 24, "px")}${t.num("Padding", "buffPad", 0, 24, "px")}</div>`;
}
