// The trigger of an alert as one sentence: "When [buff Echo of Hero] [ends] ..." plus up to two "only when" conditions (Advanced). Words come from overlay-words.
import { html, nothing } from "/shared/js/view.mjs";
import { ALERT_SOURCES, ALERT_WHEN } from "/formulas/overlay-v4.mjs";

const SRC = { buff: "a buff", hp: "HP", mp: "MP", exp: "EXP" };
const WHEN = { ends: "ends", active: "is active", "missing-for": "is missing for", below: "drops below", above: "rises above", changes: "changes", "level-up": "levels up", "perHour-below": "per hour is below", "ttl-below": "time to level is below", "left-below": "EXP left is below" };
/** @param {ReturnType<typeof import("./element-kit.mjs").elementKit>} k @param {{ id: number, name: string }[]} buffs */
export function triggerBasic(k, buffs) {
  const t = k.el()?.trigger; if (!t) return nothing;
  const when = ALERT_WHEN[t.source] || [];
  return html`<p class="ui-section-card__hint">When ...</p>
    <div class="ui-sentence">${k.sel("Source", "trigger.source", ALERT_SOURCES.map((s) => [s, SRC[s]]))}${k.sel("Event", "trigger.when", when.map((w) => [w, WHEN[w] || w]))}
      ${t.source === "buff" ? html`<label class="field">Buff<select class="select" @change=${(e) => k.edit("buff", (x) => { x.trigger.buffId = e.target.value === "any" ? "any" : Number(e.target.value); })}>
        <option value="any" ?selected=${t.buffId === "any"}>any buff</option>${buffs.map((b) => html`<option value=${b.id} ?selected=${t.buffId === b.id}>${b.name}</option>`)}</select></label>` : nothing}
      ${(t.source === "hp" || t.source === "mp") ? k.num("Percent", "trigger.pct", 1, 99, 1, "%") : nothing}
      ${t.source === "buff" && t.when === "missing-for" ? k.num("Seconds", "trigger.secs", 0, 3600, 1, "s") : nothing}
      ${t.source === "exp" && t.when !== "level-up" ? k.num("Value", "trigger.value", 0, 1e12, 1000) : nothing}</div>`;
}
export function triggerAdvanced(k) {
  const e = k.el(); if (!e) return nothing;
  const only = e.only || [];
  return html`<p class="ui-section-card__hint">Only when (at most 2). Both must be true.</p>
    ${only.map((c, i) => html`<div class="row"><span class="note">${c.source} ${c.op} ${c.value}</span><button class="btn" type="button" @click=${() => k.edit("only", (x) => { x.only.splice(i, 1); })}>Remove</button></div>`)}
    ${only.length < 2 ? html`<div class="row"><button class="btn" type="button" @click=${() => k.edit("only", (x) => { x.only.push({ source: "hp", op: ">", value: 50 }); })}>Add: HP above 50 %</button>
      <button class="btn" type="button" @click=${() => k.edit("only", (x) => { x.only.push({ source: "map", op: "is", value: "" }); })}>Add: map is ...</button></div>` : nothing}
    ${k.num("Stay at least", "holdMs", 0, 600000, 100, "ms")}${k.num("Repeat every", "repeat.everyMs", 0, 600000, 100, "ms")}${k.chk("Sound on repeat", "repeat.sound")}`;
}
