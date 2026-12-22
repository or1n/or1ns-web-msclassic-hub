// The display parts of an element (text, icon, key; for a panel also the bar) and where the element sits. Each part has its OWN size; the key is a percent of
// the icon (or Auto = the text line) with a Match toggle. Basic = what most people change; Advanced = fonts, colours, offsets (docs/OVERLAY-UX.md sections 6, 7).
import { html, nothing } from "/shared/js/view.mjs";
import { anchorGrid } from "/shared/js/anchor-grid.mjs";
import { ANCHORS, KEY_STYLES, ICON_BORDERS, EDGES } from "/formulas/overlay-v4.mjs";
import { FONTS, BAR_STYLES } from "/formulas/overlay-v3.mjs";
import { anchorFromStored, anchorToStored } from "/hub/js/aura-layout.mjs";
import { setPartOn, part } from "/hub/js/element-kit.mjs";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const FONT_OPTS = [...FONTS, "maple-game"].map((f) => [f, f === "maple-game" ? "MapleStory (game font)" : cap(f)]);
/** The on/off switch of one part. */
const toggle = (k, name, label) => html`<label class="opt"><input type="checkbox" .checked=${!!part(k.el(), name)?.on} @change=${(e) => k.edit(name, (x) => setPartOn(x, name, e.target.checked))}> ${label}</label>`;
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
export function partsBasic(k) {
  const e = k.el(); if (!e) return nothing; const p = e.parts;
  return html`<div class="ui-parts">
    ${toggle(k, "text", "Text")}${p.text?.on ? html`${k.txt("Text (use {buff} {key})", "parts.text.str", 80)}${k.num("Text size", "parts.text.size", 0.5, 30, 0.1, "% of screen height")}` : nothing}
    ${toggle(k, "icon", "Icon")}${p.icon?.on ? k.num("Icon size", "parts.icon.size", 0.5, 50, 0.1, "% of screen height") : nothing}
    ${toggle(k, "key", "Key")}${p.key?.on ? html`${k.chk("Match the text size", "parts.key.match", "The key box follows the text line")}
      <label class="opt"><input type="checkbox" .checked=${p.key.size === "auto"} @change=${(ev) => k.setAt("parts.key.size", ev.target.checked ? "auto" : 45)}> Auto size</label>
      ${p.key.size === "auto" ? nothing : k.num("Key size", "parts.key.size", 5, 300, 1, "% of icon")}` : nothing}
    ${e.kind === "panel" && e.content !== "info" && e.content !== "buffs" ? html`${toggle(k, "bar", "Bar")}${p.bar?.on ? k.sel("Bar style", "parts.bar.style", BAR_STYLES.map((s) => [s, cap(s)])) : nothing}` : nothing}
  </div>`;
}
const at9 = (k, path, label) => html`<label class="field">${label}<select class="select" @change=${(e) => k.setAt(path, e.target.value)}>${ANCHORS.map((a) => html`<option value=${a} ?selected=${a === k.el().parts[path.split(".")[1]][path.split(".")[2]]}>${a}</option>`)}</select></label>`;
export function partsAdvanced(k) {
  const e = k.el(); if (!e) return nothing; const p = e.parts;
  return html`${p.text?.on ? html`<h4>Text</h4>${k.sel("Font", "parts.text.font", FONT_OPTS)}${k.col("Colour", "parts.text.color")}${k.num("Weight", "parts.text.weight", 100, 900, 100)}${k.sel("Edge", "parts.text.edge", EDGES.map((s) => [s, cap(s)]))}${k.col("Edge colour", "parts.text.edgeColor")}${at9(k, "parts.text.at", "Sits at")}${k.num("Across", "parts.text.ox", -500, 500, 1, "% of icon")}${k.num("Down", "parts.text.oy", -500, 500, 1, "% of icon")}` : nothing}
    ${p.icon?.on ? html`<h4>Icon</h4>${k.sel("Border", "parts.icon.border", ICON_BORDERS.map((s) => [s, cap(s)]))}${k.num("Opacity", "parts.icon.opacity", 0, 1, 0.05)}` : nothing}
    ${p.key?.on ? html`<h4>Key</h4>${k.sel("Look", "parts.key.style", KEY_STYLES.map((s) => [s, cap(s)]))}${k.col("Colour", "parts.key.color")}${at9(k, "parts.key.at", "Sits at")}${k.num("Across", "parts.key.ox", -500, 500, 1, "% of icon")}${k.num("Down", "parts.key.oy", -500, 500, 1, "% of icon")}` : nothing}`;
}
/** Where the element sits on the screen: one 3x3 anchor plus an offset; scale scales every size of the element. */
export function placeBasic(k, { merged = false } = {}) {
  const e = k.el(); if (!e) return nothing;
  return html`${merged ? html`<p class="note">This element is in a merged group: the group has one place for all. Switch the group to Individual to place this one alone.</p>` : html`
    <div class="row"><span>Anchor</span>${anchorGrid({ value: anchorFromStored(e.place.anchor), label: "Anchor of this element", onChange: (a) => k.setAt("place.anchor", anchorToStored(a)) })}</div>
    ${k.num("Across", "place.dx", -100, 100, 0.1, "%")}${k.num("Down", "place.dy", -100, 100, 0.1, "%")}`}
    ${k.num("Scale", "scale", 0.1, 10, 0.05, "x")}`;
}
