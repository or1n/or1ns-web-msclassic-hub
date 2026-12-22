// The Alerts tab and the Vitals tab: one factory, two kinds (docs/OVERLAY-UX.md sections 5 to 11). Columns: list | canvas | properties.
//   list: elements of this tab (add from a template, show/hide, up/down, copy, delete with undo), plus the group switch Individual | Merged.
//   canvas: the game picture at 1 fps behind the elements; press selects, drag moves (3 px), release keeps selection and position (canvas-select).
//   properties: section cards with Basic and Advanced; every number is a field row with Reset; the effects have their own card and a locked-aspect preview.
import { html, nothing } from "/shared/js/view.mjs";
import { mountCanvasEditor } from "/shared/js/canvas-editor.mjs";
import { sectionCard } from "/shared/js/section-card.mjs";
import { renderDocument } from "/hub/overlay-element.mjs";
import { layoutDocument } from "/hub/js/element-layout.mjs";
import { TEMPLATES, addFromTemplate, duplicateElement, moveElement, removeElement, setGroupMode } from "/hub/js/element-presets.mjs";
import { itemBoxes, itemOf, anchorOfItem, applyBoxes } from "/hub/js/element-preview-math.mjs";
import { elementKit } from "/hub/js/element-kit.mjs";
import { triggerBasic, triggerAdvanced } from "/hub/js/element-trigger.mjs";
import { partsBasic, partsAdvanced, placeBasic } from "/hub/js/element-parts.mjs";
import { gaugeValues } from "/hub/js/overlay-values.mjs";
import { gaugeCard } from "/hub/js/element-gauge.mjs";
import { partItems, movePart, isPartItem } from "/hub/js/element-drag.mjs";
import { fxBasic, fxAdvanced, createFxPreview } from "/hub/js/element-fx.mjs";
import { shareCard } from "/hub/js/share-cta.mjs";
import { contentBasic } from "/hub/js/panel-props.mjs";
import { lookCard } from "/hub/js/vitals-look-editor.mjs";

/** @param {{ store: any, ui: any, deps: any, wide: () => boolean, pictureMs: () => number, values: (pick?: number) => any, grab: () => any, toast: Function, sections: any, redraw: () => void, buffs: () => { id: number, name: string }[] }} c @param {"alert" | "panel"} kind */
export function createElementsTab(c, kind) {
  const { store, ui } = c, canvasHost = document.createElement("div"), noun = kind === "alert" ? "Alert" : "Panel";
  canvasHost.className = "ui-aspect-host";
  const valuesFor = gaugeValues(c.deps.hpmp);
  let parts0 = /** @type {any} */ (null);
  let editor = /** @type {any} */ (null), origin = /** @type {any} */ (null), scales = /** @type {any} */ (null);
  const aspect = () => { const g = c.grab(); return g?.w ? g.w / g.h : 16 / 9; };
  const mine = () => store.doc.elements.filter((e) => e.kind === kind);
  const cur = () => { const e = store.element(ui.sel || ""); return e && e.kind === kind ? e : null; };
  const ctxFor = (W, H) => ({ W, H, buffCount: c.values().buffs.length });
  const docOf = () => ({ ...store.doc, elements: mine().filter((e) => e.on) });
  const preview = createFxPreview({ getEl: cur, getDoc: () => store.doc, values: () => { const e = cur(); return e ? valuesFor(e, c.values()) : c.values(); }, aspect });

  function selectEl(id) { if (id !== ui.sel) for (const col of document.querySelectorAll(".ui-cols__a, .ui-cols__b, .ui-cols__fx")) col.scrollTop = 0; ui.sel = id;const e = store.element(id || ""); editor?.select(e ? [itemOf(store.doc, e)] : []); c.redraw(); }
  function onApply(fx) {
    if (fx.type === "select") { if (isPartItem(fx.ids[0])) return; const id = fx.ids[0]; if (!id) { ui.sel = null; c.redraw(); return; } const el = id.startsWith("g:") ? (mine().find((e) => e.group === id.slice(2) && e.id === ui.sel) || mine().find((e) => e.group === id.slice(2))) : store.element(id); if (el) { ui.sel = el.id; c.redraw(); } return; }
    if (fx.type === "set" && isPartItem(Object.keys(fx.boxes)[0])) { const size = editor.size(); parts0 ||= partItems(store.doc, cur(), layoutDocument(docOf(), ctxFor(size.w, size.h))); movePart(store, parts0, fx.boxes); return; }
    if (fx.type === "set") {
      const size = editor.size(); if (!origin) { origin = Object.fromEntries(Object.entries(fx.boxes).map(([i]) => [i, { ...itemBoxes(docOf(), layoutDocument(docOf(), ctxFor(size.w, size.h)), kind)[i] }])); scales = Object.fromEntries(store.doc.elements.map((e) => [e.id, e.scale])); }
      store.mutate("Move " + Object.keys(fx.boxes).join(","), (d) => applyBoxes(d, fx.boxes, origin, { w: size.w, h: size.h }, scales)); return;
    }
    if (fx.type === "commit") { origin = null; parts0 = null; return; }
    if (fx.type === "cancel") { const size = editor.size(); if (parts0) { movePart(store, parts0, fx.boxes); parts0 = null; return; } if (origin) store.mutate("Cancel move", (d) => applyBoxes(d, fx.boxes, origin, { w: size.w, h: size.h }, scales)); origin = null; return; }
    if (fx.type === "undo") store.undo(); else if (fx.type === "redo") store.redo();
    if (fx.type === "delete") { const el = cur(); if (el) remove(el); }
    if (fx.type === "duplicate") { const el = cur(); let n = null; if (el) store.mutate("Copy " + noun, (d) => { n = duplicateElement(d, el.id); }); if (n) selectEl(n.id); }
    if (fx.type === "edit") /** @type {HTMLElement | null} */ (document.querySelector(".ui-cols__props input, .ui-cols__props select"))?.focus();
  }
  function remove(el) { store.mutate("Delete " + noun, (d) => { removeElement(d, el.id); }); selectEl(mine()[0]?.id ?? null); c.toast(`Deleted "${el.name}"`, { action: { label: "Undo", run: () => store.undo() } }); }
  function ensureEditor() {
    if (editor || !canvasHost.isConnected) return;
    editor = mountCanvasEditor(canvasHost, {
      aspect, label: `${noun} preview with the game picture`, apply: onApply, animated: () => true, zoom: true, loupe: true, menu: (id) => { const e = store.element(id); if (!e) return []; return [{ label: "Duplicate", run: () => onApply({ type: "duplicate" }) }, { label: e.on ? "Hide" : "Show", run: () => store.mutate("Show " + noun, (d) => { d.elements.find((x) => x.id === id).on = !e.on; }) }, { label: "Bring forward", run: () => store.mutate("Reorder", (d) => { moveElement(d, id, 1); }) }, { label: "Delete", run: () => remove(e) }]; }, pictureMs: () => c.pictureMs(),
      anchor: (id) => anchorOfItem(store.doc, id),
      picture: (ctx, w, h) => { const g = (() => { try { return c.grab(); } catch { return null; } })(); if (g?.source) { try { ctx.drawImage(g.source, 0, 0, w, h); return; } catch { /* not drawable yet */ } } const gr = ctx.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "#26384a"); gr.addColorStop(1, "#0d141c"); ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); },
      paint: (ctx, w, h, t) => { const d = docOf(); renderDocument(ctx, w, h, d, c.values(), { t: t * 1000, buffCount: c.values().buffs.length, visible: new Set(d.elements.map((e) => e.id)), valuesFor }); },
      items: (w, h) => { const d = docOf(), lay = layoutDocument(d, ctxFor(w, h)), items = itemBoxes(d, lay, kind); const o = {}; for (const [id, box] of Object.entries(items)) { const el = store.element(id); const g = id.startsWith("g:") ? store.doc.groups.find((x) => x.id === id.slice(2)) : null; o[id] = { box, label: el?.name || (g ? `${g.name} (merged)` : id), tone: kind === "alert" ? "accent" : "info" }; } const e = cur(); if (kind === "alert" && e?.on) for (const [id, it] of Object.entries(partItems(store.doc, e, lay))) o[id] = { box: it.box, label: it.label, tone: "info" }; return o; },
    });
    const e = cur(); if (e) editor.select([itemOf(store.doc, e)]);
  }
  // ---- list ----
  function list() {
    const els = mine(), groups = store.doc.groups.filter((g) => els.some((e) => e.group === g.id));
    const row = (e, i) => html`<li class="ui-aura" data-selected=${String(e.id === ui.sel)} data-on=${String(e.on)} @click=${() => selectEl(e.id)} @keydown=${(ev) => { if (ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); selectEl(e.id); } }}>
      <input type="checkbox" .checked=${e.on} aria-label=${"Show " + e.name} title="Show or hide" @click=${(ev) => ev.stopPropagation()} @change=${(ev) => store.mutate("Show " + noun, (d) => { d.elements.find((x) => x.id === e.id).on = ev.target.checked; })}>
      <button type="button" class="ui-aura__name ui-aura__pick" aria-pressed=${String(e.id === ui.sel)}>${e.name}</button>
      <span class="row" @click=${(ev) => ev.stopPropagation()}>
        <button class="btn btn--sm" type="button" aria-label="Move up" ?disabled=${i === 0} @click=${() => store.mutate("Reorder", (d) => { moveElement(d, e.id, -1); })}>Up</button>
        <button class="btn btn--sm" type="button" aria-label="Move down" ?disabled=${i === els.length - 1} @click=${() => store.mutate("Reorder", (d) => { moveElement(d, e.id, 1); })}>Down</button>
        <button class="btn btn--sm" type="button" @click=${() => { let n = null; store.mutate("Copy " + noun, (d) => { n = duplicateElement(d, e.id); }); if (n) selectEl(n.id); }}>Copy</button>
        <button class="btn btn--sm btn--danger" type="button" @click=${() => remove(e)}>Delete</button></span></li>`;
    const menu = Object.entries(TEMPLATES).filter(([, t]) => t.tab === (kind === "alert" ? "alerts" : "vitals")).filter(() => kind === "alert" || els.length === 0);   // one Vitals panel: add only when there is none
    return html`<section class="ui-stack" aria-label=${noun + " list"}>
      <div class="row ui-listhead"><h2>${kind === "alert" ? "Alerts" : "Panels"}</h2>
        <select class="select btn btn--primary btn--sm" aria-label=${"Add " + noun.toLowerCase()} @change=${(ev) => { const k = ev.target.value; ev.target.value = ""; if (!k) return; let n = null; store.mutate("Add " + noun, (d) => { n = addFromTemplate(d, k); }); if (n) selectEl(n.id); else c.toast("The list is full (64 elements)", { tone: "warn" }); }}>
          <option value="">+ Add ${noun.toLowerCase()}</option>${menu.map(([k, t]) => html`<option value=${k} title=${t.hint}>${t.label}</option>`)}</select>
        ${groups.map((g) => html`<div class="ui-seg" role="group" aria-label=${g.name + " group"}>${[["individual", "Individual"], ["merged", "Merged"]].map(([m, n]) => html`<button type="button" class="btn btn--sm" aria-pressed=${String(g.mode === m)} title=${m === "merged" ? "One place for the whole group, drawn as one block" : "Each element has its own place"} @click=${() => store.mutate("Group mode", (d) => { setGroupMode(d, g.id, m); })}>${n}</button>`)}</div>`)}
        <button class="btn btn--sm" type="button" ?disabled=${!store.history.canUndo} @click=${() => store.undo()}>Undo</button><button class="btn btn--sm" type="button" ?disabled=${!store.history.canRedo} @click=${() => store.redo()}>Redo</button></div>
      ${els.length ? html`<ul class="ui-aura-list" aria-label=${noun + "s"}>${els.map(row)}</ul>` : html`<div class="ui-step"><b>1</b><span>${kind === "alert" ? "No alerts yet: click + Add alert, choose Buff / HP low / MP low / EXP." : "No Vitals panel yet: click + Add panel, then tick HP, MP, EXP, details, map and buffs."}</span></div>`}</section>`;
  }
  // ---- properties: A (left of the preview), B (right of it), effects (under the preview, next to the list) ----
  function propsParts() {
    const e = cur(); if (!e) return { a: html`<div class="ui-step"><b>2</b><span>${mine().length ? `Select ${kind === "alert" ? "an alert" : "a panel"} in the list under the preview to edit it` : `Add ${kind === "alert" ? "an alert" : "a panel"} in the list under the preview, then configure it here`}.</span></div>`, b: nothing, fx: nothing };
    const k = elementKit(store, e.id), card = (key, title, basic, advanced, hint) => sectionCard({ key: `${kind}:${key}`, title, hint, basic, advanced, store: c.sections, onToggle: () => c.redraw() });
    const merged = store.doc.groups.find((g) => g.id === e.group)?.mode === "merged";
    return {
      a: html`<div class="ui-stack"><div class="row">${k.txt("Name", "name", 40)}${k.chk("On", "on")}</div>
        ${gaugeCard({ el: e, hpmp: c.deps.hpmp, card, redraw: () => { c.redraw(); editor?.refresh(); preview.refresh(); } })}
        ${kind === "alert" ? card("when", "When it shows", triggerBasic(k, c.buffs()), triggerAdvanced(k)) : card("content", "What it shows", contentBasic(k))}</div>`,
      b: html`<div class="ui-stack">${card("show", "Look: text, icon, key", partsBasic(k), kind === "panel" ? null : partsAdvanced(k), "Each part has its own size.")}${card("place", "Place", placeBasic(k, { merged }))}</div>`,
      // a vitals panel is always on screen: it has no effects, so its bar look takes that space
      fx: kind === "panel" ? card("barlook", "Bar look", lookCard(k), null, "Pick a preset, then change any field.") : card("fx", "Effects", html`${fxBasic(k)}${preview.view()}`, fxAdvanced(k), "Glow, outline and animation of the whole element."),
    };
  }
  /** MWatch shows the HP / MP alert from the profile's gauge config: its text follows the element. */
  function syncText() {
    const e = cur(), s = e?.kind === "alert" ? e.trigger?.source : "", str = e?.parts.text?.str;
    if ((s === "hp" || s === "mp") && str && c.deps.hpmp.config()[s].on && c.deps.hpmp.config()[s].text !== str.slice(0, 40)) c.deps.hpmp.change(s, { text: str.slice(0, 40) });
  }
  const held = {};   // lit takes a card out of the page on a tab change: keep the element, getElementById would not find it again
  const node = (id) => { const n = (held[id] ||= document.getElementById(id)); if (n) n.hidden = false; return n; };
  let last = "";   // this tab's own selection: coming back (or a first visit) shows it instead of an empty property column
  function keepSelected() { if (cur()) { last = ui.sel; return; } const e = mine().find((x) => x.id === last) ?? mine()[0]; if (e) { last = ui.sel = e.id; editor?.select([itemOf(store.doc, e)]); } }
  return {
    view() { keepSelected();
      const buffArea = kind === "alert" ? html`<section class="ui-buffarea" aria-label="Which buffs to track"><div class="ui-buffarea__head"><h2>Which buffs to track</h2><details><summary>Add buffs</summary><div>${node("cAdd")}</div></details><details><summary>Rules</summary><div>${node("rulesHost")}</div></details></div><div>${node("cBuffs")}</div></section>` : nothing;
      const pp = propsParts();
      return html`<div class="ui-cols"><div class="ui-cols__a">${pp.a}</div>
      <div class="ui-cols__main"><div class="ui-stagewrap" data-cta=${kind === "panel" ? "top" : "bottom"}>${canvasHost}${shareCard(c.deps, ui, c.redraw)}</div></div>
      <div class="ui-cols__b">${pp.b}</div>
      <div class="ui-cols__under"><div class="ui-cols__list">${list()}${kind === "alert" ? html`<details class="ui-sound"><summary>Sound of the alerts</summary>${node("cSound")}</details>` : nothing}</div><div class="ui-cols__fx">${pp.fx}</div></div>${buffArea}</div>`; },
    after() { ensureEditor(); syncText(); preview.mount(); editor?.refresh(); preview.refresh(); },
    show() { ensureEditor(); editor?.refresh(); },
    refresh() { editor?.refresh(); preview.refresh(); },
    select: selectEl,
    destroy() { editor?.destroy(); preview.destroy(); },
  };
}
