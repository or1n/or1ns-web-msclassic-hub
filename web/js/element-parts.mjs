// The display parts of an element (text, icon, key; for a panel also the bar) and where the element sits. Each part has its OWN size; the key is a percent of
// the icon (or Auto = the text line) with a Match toggle. Basic = what most people change; Advanced = fonts, colours, offsets (docs/OVERLAY-UX.md sections 6, 7).
import { html, nothing } from "/shared/js/view.mjs";
import { anchorGrid } from "/shared/js/anchor-grid.mjs";
import { KEY_STYLES, ICON_BORDERS, EDGES } from "/formulas/overlay-v4.mjs";
import { FONTS } from "/formulas/overlay-v3.mjs";
import { anchorFromStored, anchorToStored } from "/hub/js/aura-layout.mjs";
import { setPartOn, part } from "/hub/js/element-kit.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { segmented } from "/shared/js/segmented.mjs";
import { PLACES, placeOf, setPlace, keepIcon, keepPlace } from "/hub/js/element-place.mjs";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const FONT_OPTS = [...FONTS, "maple-game"].map((f) => [f, f === "maple-game" ? "MapleStory (game font)" : cap(f)]);
const PARTS = [["icon", "Icon"], ["text", "Text"], ["key", "Key"]];
/** The on/off switch of one part. */
const toggle = (k, name, label) => html`<label class="opt"><input type="checkbox" .checked=${!!part(k.el(), name)?.on} @change=${(e) => k.edit(name, (x) => setPartOn(x, name, e.target.checked))}> ${label}</label>`;
/** One column per part (icon, text, key); rows: shown, size, place, nudge across, nudge down. */
export function partsBasic(k) {
  const e = k.el(); if (!e || e.kind === "panel") return nothing; const p = e.parts;
  const row = (title, cell) => html`<div class="ui-matrix__head">${title}</div>${PARTS.map(([n]) => html`<div class="ui-matrix__cell">${p[n]?.on ? cell(n) : html`<span class="note">off</span>`}</div>`)}`;
  return html`<div class="ui-matrix" role="group" aria-label="Text, icon and key">
      <div class="ui-matrix__head"></div>${PARTS.map(([n, label]) => html`<div class="ui-matrix__col">${toggle(k, n, label)}</div>`)}
      ${row("Size (% screen, key % icon)", (n) => (n === "icon" ? k.num("Icon size (% screen)", "parts.icon.size", 0.5, 50, 0.01) : n === "text" ? k.num("Text size (% screen)", "parts.text.size", 0.5, 30, 0.01) : keySize(k)))}
      ${row("Place", (n) => (n === "icon" ? html`<span class="note">Drag it, or Place</span>` : placeGrid(k, n)))}
      ${row("Across", (n) => (n === "icon" ? nothing : nudge(k, n, "x")))}
      ${row("Down", (n) => (n === "icon" ? nothing : nudge(k, n, "y")))}
    </div>
    ${p.text?.on ? k.txt("Text (use {buff} {key})", "parts.text.str", 80) : nothing}`;
}
/** The key is as high as the text line, or a percent of the icon. One choice, so the percent always applies when it shows. */
function keySize(k) {
  const key = k.el().parts.key, text = key.match || key.size === "auto";
  const mode = (v) => k.edit("key size", (x) => keepPlace(x, () => { x.parts.key.match = false; x.parts.key.size = v === "text" ? "auto" : typeof x.parts.key.size === "number" ? x.parts.key.size : 45; }));
  return html`${segmented({ label: "Key size", showLabel: false, value: text ? "text" : "icon", options: [{ value: "text", title: "The key is as high as the text line", text: "Text" }, { value: "icon", title: "The key is a percent of the icon", text: "% icon" }], onChange: mode })}
    ${text ? nothing : k.num("Key size", "parts.key.size", 5, 300, 0.01, "% icon")}`;
}
/* The shared 3x3 grid names the side places as anchors. */
const GRID = { above: "top-center", below: "bottom-center", left: "middle-left", right: "middle-right", centre: "center" };
const setAtPlace = (k, name, pos, x, y) => k.edit(`${name}-place`, (e) => keepIcon(e, () => setPlace(e, name, pos, x, y)));
function placeGrid(k, name) {
  const cur = placeOf(k.el(), name);
  return html`${anchorGrid({ value: GRID[cur.name] ?? cur.name, label: `${name} position around the icon`, onChange: (a) => setAtPlace(k, name, Object.keys(GRID).find((n) => GRID[n] === a) ?? a, 0, 0) })}
    <span class="note">${PLACES.find(([v]) => v === cur.name)?.[1]}</span>`;
}
function nudge(k, name, axis) {
  const cur = placeOf(k.el(), name);
  return fieldRow({ label: `${name === "key" ? "Key" : "Text"} ${axis === "x" ? "across" : "down"}`, value: cur[axis], def: 0, min: -500, max: 500, step: 1, unit: "% icon", id: `e-${k.el().id}-${name}-${axis}`, onChange: (n) => setAtPlace(k, name, cur.name, axis === "x" ? n : cur.x, axis === "y" ? n : cur.y) });
}
export function partsAdvanced(k) {
  const e = k.el(); if (!e) return nothing; const p = e.parts;
  return html`${p.text?.on ? html`<h4>Text</h4>${k.sel("Font", "parts.text.font", FONT_OPTS)}${k.col("Colour", "parts.text.color")}${k.num("Weight", "parts.text.weight", 100, 900, 100)}${k.sel("Edge", "parts.text.edge", EDGES.map((s) => [s, cap(s)]))}${k.col("Edge colour", "parts.text.edgeColor")}` : nothing}
    ${p.icon?.on ? html`<h4>Icon</h4>${k.sel("Border", "parts.icon.border", ICON_BORDERS.map((s) => [s, cap(s)]))}${k.num("Opacity", "parts.icon.opacity", 0, 1, 0.05)}` : nothing}
    ${p.key?.on ? html`<h4>Key</h4>${k.sel("Look", "parts.key.style", KEY_STYLES.map((s) => [s, cap(s)]))}${k.col("Colour", "parts.key.color")}` : nothing}`;
}
/** Where the element sits on the screen: one 3x3 anchor plus an offset; scale scales every size of the element. */
export function placeBasic(k, { merged = false } = {}) {
  const e = k.el(); if (!e) return nothing;
  return html`${merged ? html`<p class="note">This element is in a merged group: the group has one place for all. Switch the group to Individual to place this one alone.</p>` : html`
    <div class="row"><span>Anchor</span>${anchorGrid({ value: anchorFromStored(e.place.anchor), label: "Anchor of this element", onChange: (a) => k.setAt("place.anchor", anchorToStored(a)) })}</div>
    ${k.num("Across", "place.dx", -100, 100, 0.1, "%")}${k.num("Down", "place.dy", -100, 100, 0.1, "%")}`}
    ${k.num("Scale", "scale", 0.1, 10, 0.01, "x")}`;
}
