// The display parts of an element (text, icon, key; for a panel also the bar) and where the element sits. Each part has its OWN size; the key is a percent of
// the icon (or Auto = the text line) with a Match toggle. Basic = what most people change; Advanced = fonts, colours, offsets (docs/OVERLAY-UX.md sections 6, 7).
import { html, nothing } from "/shared/js/view.mjs";
import { anchorGrid } from "/shared/js/anchor-grid.mjs";
import { KEY_STYLES, ICON_BORDERS, EDGES } from "/formulas/overlay-v4.mjs";
import { FONTS, BAR_STYLES } from "/formulas/overlay-v3.mjs";
import { anchorFromStored, anchorToStored } from "/hub/js/aura-layout.mjs";
import { setPartOn, part } from "/hub/js/element-kit.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { PLACES, placeOf, setPlace, keepIcon } from "/hub/js/element-place.mjs";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const FONT_OPTS = [...FONTS, "maple-game"].map((f) => [f, f === "maple-game" ? "MapleStory (game font)" : cap(f)]);
/** The on/off switch of one part. */
const toggle = (k, name, label) => html`<label class="opt"><input type="checkbox" .checked=${!!part(k.el(), name)?.on} @change=${(e) => k.edit(name, (x) => setPartOn(x, name, e.target.checked))}> ${label}</label>`;
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
export function partsBasic(k) {
  const e = k.el(); if (!e) return nothing; const p = e.parts;
  if (e.kind === "panel") return panelParts(k);
  return html`<div class="ui-parts"><div class="ui-part">
    ${toggle(k, "icon", "Icon")}${p.icon?.on ? k.num("Icon size", "parts.icon.size", 0.5, 50, 0.1, "% screen") : nothing}</div>
    <div class="ui-part">${toggle(k, "key", "Key")}${p.key?.on ? html`${placeControl(k, "key", "Key")}
      ${k.chk("Match the text size", "parts.key.match", "The key box follows the text line")}
      <label class="opt"><input type="checkbox" .checked=${p.key.size === "auto"} @change=${(ev) => k.setAt("parts.key.size", ev.target.checked ? "auto" : 45)}> Auto size</label>
      ${p.key.size === "auto" ? nothing : k.num("Key size", "parts.key.size", 5, 300, 1, "% icon")}` : nothing}</div>
    <div class="ui-part">${toggle(k, "text", "Text")}${p.text?.on ? html`${k.txt("Text (use {buff} {key})", "parts.text.str", 80)}${k.num("Text size", "parts.text.size", 0.5, 30, 0.1, "% screen")}${placeControl(k, "text", "Text")}` : nothing}</div>
  </div>`;
}
/** A panel has a fixed layout: only the sizes and the bar style it reads. */
function panelParts(k) {
  const e = k.el(), p = e.parts, bars = e.content !== "info" && e.content !== "buffs";
  return html`<div class="ui-parts"><div class="ui-part">
    ${p.text ? k.num("Text size", "parts.text.size", 0.5, 30, 0.1, "% screen") : nothing}
    ${p.icon && (e.show?.buffs || e.content === "buffs") ? k.num("Buff icon size", "parts.icon.size", 0.5, 50, 0.1, "% screen") : nothing}
    ${p.bar && bars ? html`${k.sel("Bar style", "parts.bar.style", BAR_STYLES.map((s) => [s, cap(s)]))}
      ${barSize(k, "w", "Bar width", 20, "% screen")}${barSize(k, "h", "Bar height", 2, "% screen")}` : nothing}
  </div></div>`;
}
const barSize = (k, f, label, def, unit) => fieldRow({ label, value: typeof k.el().parts.bar[f] === "number" ? k.el().parts.bar[f] : def, def, min: 0.5, max: 100, step: 0.5, unit, id: `e-${k.el().id}-bar-${f}`, onChange: (n) => k.setAt(`parts.bar.${f}`, n) });
/** One choice of where the key or the text sits beside the icon, plus a small nudge. The icon does not move. */
/* The shared 3x3 grid names the side places as anchors. */
const GRID = { above: "top-center", below: "bottom-center", left: "middle-left", right: "middle-right", centre: "center" };
function placeControl(k, name, label) {
  const cur = placeOf(k.el(), name);
  const set = (pos, x, y) => k.edit(`${name}-place`, (e) => keepIcon(e, () => setPlace(e, name, pos, x, y)));
  const nudge = (axis, title) => fieldRow({ label: `${label} ${title}`, value: cur[axis], def: 0, min: -500, max: 500, step: 1, unit: "% icon", id: `e-${k.el().id}-${name}-${axis}`, onChange: (n) => set(cur.name, axis === "x" ? n : cur.x, axis === "y" ? n : cur.y) });
  const grid = anchorGrid({ value: GRID[cur.name] ?? cur.name, label: `${label} position around the icon`, onChange: (a) => set(Object.keys(GRID).find((n) => GRID[n] === a) ?? a, 0, 0) });
  return html`<div class="row"><span>${label} position: <b>${PLACES.find(([v]) => v === cur.name)?.[1]}</b></span>${grid}</div><p class="note">Or drag the ${label.toLowerCase()} in the preview.</p>
    ${nudge("x", "nudge X")}${nudge("y", "nudge Y")}`;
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
    ${k.num("Scale", "scale", 0.1, 10, 0.05, "x")}`;
}
