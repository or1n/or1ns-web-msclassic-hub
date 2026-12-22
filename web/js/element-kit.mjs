// Field builders for one overlay element (v4): every control edits ONE element through store.mutate (one undo step per label), every number is a fieldRow
// with a reset-to-default button. `def` for a field is the value of a fresh element (normalizeElement), so Reset always means "back to the default".
import { html } from "/shared/js/view.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { normalizeElement } from "/formulas/overlay-v4.mjs";
import { keepPlace } from "/hub/js/element-place.mjs";

// A size change keeps the key at its named place beside the icon.
const SIZES = ["parts.key.size", "parts.key.match", "parts.icon.size", "parts.text.size"];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const at = (o, path) => path.split(".").reduce((v, k) => (v == null ? v : v[k]), o);
/** @param {any} store @param {string} id element id */
export function elementKit(store, id) {
  const el = () => store.element(id);
  const edit = (label, fn) => store.mutate(`${id}:${label}`, (d) => { const e = d.elements.find((x) => x.id === id); if (e) fn(e, d); });
  const setAt = (path, v) => edit(path, (e) => { const ks = path.split("."); const last = ks.pop(); let o = e; for (const k of ks) o = o[k] ??= {}; if (SIZES.includes(path)) keepPlace(e, () => { o[last] = v; }); else o[last] = v; });
  const fresh = (kind) => normalizeElement({ kind, parts: { icon: {}, key: {}, text: {}, bar: {} } });
  return {
    el, edit, setAt,
    /** number with a reset: `path` is where it lives on the element ("place.dx", "parts.text.size", "fx.glow.strength") */
    num(label, path, min, max, step = 1, unit = "", opts = {}) {
      const e = el(), d = at(fresh(e?.kind), path), v = at(e, path);
      return fieldRow({ label, value: typeof v === "number" ? v : (d ?? 0), def: opts.def ?? d, min, max, step, unit, id: `e-${id}-${slug(path)}`, slider: opts.slider ?? false, onChange: (n) => setAt(path, n) });
    },
    sel: (label, path, options) => html`<label class="field">${label}<select class="select" @change=${(ev) => setAt(path, ev.target.value)}>${options.map(([v, n]) => html`<option value=${v} ?selected=${v === at(el(), path)}>${n ?? v}</option>`)}</select></label>`,
    chk: (label, path, hint = "") => html`<label class="opt" title=${hint}><input type="checkbox" .checked=${!!at(el(), path)} @change=${(ev) => setAt(path, ev.target.checked)}> ${label}</label>`,
    txt: (label, path, max = 120, hint = "") => html`<label class="field">${label}<input class="input" maxlength=${max} .value=${at(el(), path) ?? ""} title=${hint} @input=${(ev) => setAt(path, ev.target.value)}></label>`,
    col: (label, path) => html`<label class="field">${label}<input class="input" type="color" .value=${at(el(), path) || "#ffffff"} @input=${(ev) => setAt(path, ev.target.value)}></label>`,
    /** two-button switch (never both): value in `path`, options [[value, label]] */
    seg: (label, path, options) => html`<div class="ui-seg" role="group" aria-label=${label}>${options.map(([v, n]) => html`<button type="button" class="btn" aria-pressed=${String(at(el(), path) === v)} @click=${() => setAt(path, v)}>${n}</button>`)}</div>`,
  };
}
export const part = (e, k) => e?.parts?.[k] ?? null;
/** Adds a part with its defaults (as the normalizer makes it) or removes it. */
export function setPartOn(e, k, on) {
  if (on && !e.parts[k]) e.parts[k] = normalizeElement({ kind: e.kind, parts: { [k]: {} } }).parts[k];
  else if (e.parts[k]) e.parts[k].on = on;
}
