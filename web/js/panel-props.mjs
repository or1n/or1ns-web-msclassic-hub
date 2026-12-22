// What the ONE Vitals panel shows (docs/OVERLAY-UX.md section 6): a switch per part (nothing ticked = no panel on screen), the detail rows, and whether
// the details sit above or below the bars. Writes show / details / order / on, never the old content fields.
import { html, nothing } from "/shared/js/view.mjs";
import { segmented } from "/shared/js/segmented.mjs";
import { SHOW_KEYS, DETAIL_ROWS } from "/formulas/overlay-v4-panel.mjs";
import { INFO_LABEL } from "/hub/overlay-element.mjs";

const PART = { hp: "HP", mp: "MP", exp: "EXP", details: "Details", map: "Current map", buffs: "Active buffs" };
/** The show flags as they are on screen: a panel that is switched off shows nothing. */
export const shownParts = (e) => Object.fromEntries(SHOW_KEYS.map((p) => [p, e.on !== false && !!e.show?.[p]]));
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
export function showCard(k) {
  const e = k.el(); if (!e || e.kind !== "panel") return nothing; const show = shownParts(e), rows = e.details || [];
  const toggle = (p, v) => k.edit("show", (x) => { x.show = { ...shownParts(x), [p]: v }; x.on = SHOW_KEYS.some((s) => x.show[s]); });
  return html`<div class="ui-checks" role="group" aria-label="Show in the panel">${SHOW_KEYS.map((p) => html`<label class="opt"><input type="checkbox" .checked=${show[p]} @change=${(ev) => toggle(p, ev.target.checked)}> ${PART[p]}</label>`)}</div>
    ${SHOW_KEYS.some((p) => show[p]) ? nothing : html`<p class="note" role="status">Nothing is ticked: no panel is drawn on screen.</p>`}
    ${show.details ? html`<fieldset class="ui-checks"><legend>Detail rows</legend>${DETAIL_ROWS.map((r) => html`<label class="opt"><input type="checkbox" .checked=${rows.includes(r)}
      @change=${(ev) => k.edit("details", (x) => { const s = new Set(x.details || []); if (ev.target.checked) s.add(r); else s.delete(r); x.details = DETAIL_ROWS.filter((i) => s.has(i)); })}> ${INFO_LABEL[r]}</label>`)}</fieldset>` : nothing}
    ${show.details || show.map ? segmented({ label: "Details, compared with the bars", value: e.order, options: [{ value: "details-first", title: "Details above the bars", text: "Above" }, { value: "bars-first", title: "Details below the bars", text: "Below" }], onChange: (v) => k.setAt("order", v) }) : nothing}`;
}
