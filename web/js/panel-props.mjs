// The ONE configurable Vitals panel (docs/OVERLAY-UX.md section 6): a checkbox for each part (HP, MP, EXP, details rows, current map, active buffs row),
// where the buffs attach (above, below, alone), and whether bars or details come first. Writes show / details / buffsAttach / order, never the old content fields.
import { html, nothing } from "/shared/js/view.mjs";
import { SHOW_KEYS, DETAIL_ROWS, BUFFS_ATTACH, PANEL_ORDER } from "/formulas/overlay-v4-panel.mjs";
import { INFO_LABEL } from "/hub/overlay-element.mjs";

const PART = { hp: "HP", mp: "MP", exp: "EXP", details: "Details (rows below)", map: "Current map", buffs: "Active buffs row" };
const ATTACH = { above: "Above the bars", below: "Below the bars", alone: "Alone at the top of the screen" };
const ORDER = { "bars-first": "Bars first, then details", "details-first": "Details first, then bars" };
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k */
export function contentBasic(k) {
  const e = k.el(); if (!e || e.kind !== "panel") return nothing; const show = e.show || {}, rows = e.details || [];
  return html`<fieldset class="ui-checks"><legend>Show in the panel</legend>${SHOW_KEYS.map((p) => html`<label class="opt"><input type="checkbox" .checked=${!!show[p]} @change=${(ev) => k.setAt("show." + p, ev.target.checked)}> ${PART[p]}</label>`)}</fieldset>
    ${show.details ? html`<fieldset class="ui-checks"><legend>Details rows</legend>${DETAIL_ROWS.map((r) => html`<label class="opt"><input type="checkbox" .checked=${rows.includes(r)}
      @change=${(ev) => k.edit("details", (x) => { const s = new Set(x.details || []); if (ev.target.checked) s.add(r); else s.delete(r); x.details = DETAIL_ROWS.filter((i) => s.has(i)); })}> ${INFO_LABEL[r]}</label>`)}</fieldset>` : nothing}
    ${show.buffs ? html`<label class="field">Buffs row<select class="select" @change=${(ev) => k.setAt("buffsAttach", ev.target.value)}>${BUFFS_ATTACH.map((a) => html`<option value=${a} ?selected=${a === e.buffsAttach}>${ATTACH[a]}</option>`)}</select></label>` : nothing}
    <label class="field">Order<select class="select" @change=${(ev) => k.setAt("order", ev.target.value)}>${PANEL_ORDER.map((o) => html`<option value=${o} ?selected=${o === e.order}>${ORDER[o]}</option>`)}</select></label>`;
}
