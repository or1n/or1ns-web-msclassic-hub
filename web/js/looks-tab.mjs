// The Looks tab: start from a template, copy the style of one element to another, export and import the whole overlay as JSON.
// Import is checked (validateV4) before anything changes, and one undo step brings the old overlay back.
import { html, nothing } from "/shared/js/view.mjs";
import { sectionCard } from "/shared/js/section-card.mjs";
import { normalizeV4, validateV4 } from "/formulas/overlay-v4.mjs";
import { TEMPLATES, addFromTemplate, copyElementStyle } from "/hub/js/element-presets.mjs";

/** @param {{ store: any, ui: any, toast: Function, sections: any, redraw: () => void, goto: (tab: string) => void }} c */
export function createLooksTab(c) {
  const { store } = c, st = { from: "", to: "", names: new Set(["parts", "fx"]), text: "", err: "" };
  const exportText = () => { const d = structuredClone(store.doc); delete d.legacy; delete d.design; return JSON.stringify(d, null, 2); };
  function doImport() {
    let raw; try { raw = JSON.parse(st.text); } catch { st.err = "That is not valid JSON."; c.redraw(); return; }
    const v = validateV4(raw); if (!v.ok) { st.err = v.errors.slice(0, 3).join("; "); c.redraw(); return; }
    const n = normalizeV4(raw); store.mutate("Import overlay", (d) => { d.elements = n.elements; d.groups = n.groups; }); st.err = ""; st.text = ""; c.toast(`Imported ${n.elements.length} elements. Undo brings the old overlay back.`, { tone: "ok", action: { label: "Undo", run: () => store.undo() } }); c.redraw();
  }
  const sel = (label, key) => html`<label class="field">${label}<select class="select" @change=${(e) => { st[key] = e.target.value; }}><option value="">Choose ...</option>${store.doc.elements.map((e) => html`<option value=${e.id} ?selected=${st[key] === e.id}>${e.name}</option>`)}</select></label>`;
  const card = (key, title, basic, hint) => sectionCard({ key: "looks:" + key, title, hint, basic, store: c.sections });
  return {
    view() {
      return html`<div class="ui-stack ui-looks">
        ${card("templates", "Templates", html`<div class="ui-looks__grid">${Object.entries(TEMPLATES).map(([k, t]) => html`<button class="btn" type="button" title=${t.hint} @click=${() => { let n = null; store.mutate("Add " + t.label, (d) => { n = addFromTemplate(d, k); }); if (n) { c.ui.sel = n.id; c.goto(t.tab); } else c.toast("The list is full (64 elements)", { tone: "warn" }); }}>${t.label}</button>`)}</div>`, "Add a ready-made alert or panel, then change it in its own tab.")}
        ${card("copy", "Copy a style", html`${sel("From", "from")}${sel("To", "to")}
          <label class="opt"><input type="checkbox" .checked=${st.names.has("parts")} @change=${(e) => { e.target.checked ? st.names.add("parts") : st.names.delete("parts"); }}> Text, icon and key look</label>
          <label class="opt"><input type="checkbox" .checked=${st.names.has("fx")} @change=${(e) => { e.target.checked ? st.names.add("fx") : st.names.delete("fx"); }}> Effects</label>
          <button class="btn" type="button" @click=${() => { let ok = false; store.mutate("Copy style", (d) => { ok = copyElementStyle(d, st.from, st.to, [...st.names]); }); c.toast(ok ? "Style copied. Place and content stay as they were." : "Choose two different elements.", { tone: ok ? "ok" : "warn" }); }}>Copy style</button>`, "Copies the look, never the place or what it shows.")}
        ${card("export", "Export", html`<textarea class="input" rows="8" readonly aria-label="Overlay as JSON" .value=${exportText()}></textarea>
          <button class="btn" type="button" @click=${() => navigator.clipboard?.writeText(exportText()).then(() => c.toast("Copied to the clipboard.", { tone: "ok" }), () => c.toast("The browser blocked the clipboard. Select the text and copy it.", { tone: "warn" }))}>Copy to clipboard</button>`)}
        ${card("import", "Import", html`<textarea class="input" rows="6" aria-label="Paste overlay JSON" placeholder="Paste exported overlay JSON here" .value=${st.text} @input=${(e) => { st.text = e.target.value; }}></textarea>
          ${st.err ? html`<p class="note" role="alert">${st.err}</p>` : nothing}<button class="btn" type="button" @click=${doImport}>Replace my alerts and panels</button>`, "Replaces the alerts and panels. The watch areas stay.")}
      </div>`;
    },
    refresh() {}, show() {},
  };
}
