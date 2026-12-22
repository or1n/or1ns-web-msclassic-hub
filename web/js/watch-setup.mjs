// The Setup tab: WATCH AREAS only (docs/OVERLAY-UX.md section 4). Buff, Vitals, HP, MP, EXP and Map watch area, each a box on the game picture with its name.
// Per area: Test read, Reset to auto, Lock, and "pinned" the moment you drag it. The Map watch area also says which layout the map reader sees:
// open panel, closed bar, or no minimap (which counts as closed). The capture line and the parse rate live here too.
import { html, nothing } from "/shared/js/view.mjs";
import { mountCanvasEditor } from "/shared/js/canvas-editor.mjs";
import { sectionCard } from "/shared/js/section-card.mjs";
import { fieldRow } from "/shared/js/field-row.mjs";
import { numberField } from "/shared/js/number-field.mjs";
import { resizeFromAnchor, anchorName } from "/shared/js/anchor-box.mjs";
import { AREA_DEFAULTS } from "/formulas/overlay-v4.mjs";
import { clampFps } from "/formulas/overlay-config.mjs";
import { costShare } from "/formulas/parse-rate.mjs";
import { WATCH_AREAS, areaById, areaLabel, layoutWord } from "/hub/js/watch-areas.mjs";
import { shareCard } from "/hub/js/share-cta.mjs";
import { rectFractions, readLabel } from "/hub/js/last-read.mjs";

const r1 = (v) => Math.round(v * 10) / 10;
export const FOUND = { buff: "buff icons", vitals: "status bar", hp: "HP gauge", mp: "MP gauge", exp: "EXP bar", map: "map title" };
/** The box YOU drew (roughly) in % of the picture: the reader finds the exact part inside it. */
export const areaBox = (doc, id) => { const a = doc.watch.areas[id]; return { x: a.x, y: a.y, w: a.w, h: a.h }; };
/** The exact part the reader found, as { box (% of the picture), label } or null. */
export function foundPart(id, rec) {
  const f = rectFractions(rec); if (!f) return null;
  const conf = rec?.confidence != null ? ` ${Math.round(rec.confidence * 100)} %` : "";
  return { box: { x: f.x * 100, y: f.y * 100, w: f.w * 100, h: f.h * 100 }, label: `found: ${FOUND[id] || id}${conf}` };
}
/** A reader record counts as read only when it actually holds something. */
export const isRead = (rec) => !!(rec && (rec.rect || rec.value != null || rec.text));
/** @param {{ store: any, ui: any, deps: any, wide: () => boolean, pictureMs: () => number, toast: Function, sections: any, redraw: () => void, cap: () => any, capHost: HTMLElement }} c */
export function createSetupTab(c) {
  const { store, ui, deps } = c, host = document.createElement("div"); host.className = "ui-aspect-host";
  let editor = /** @type {any} */ (null), sel = "buff";
  const held = {};   // lit takes a card out of the page on a tab change: keep the element, getElementById would not find it again
  const node = (id) => { const n = (held[id] ||= document.getElementById(id)); if (n) n.hidden = false; return n; };
  const aspect = () => { const g = deps.grab(); return g?.w ? g.w / g.h : 16 / 9; };
  const recs = () => { const r = deps.lastRead(), m = deps.mapRecord(); return { hp: r.hp, mp: r.mp, exp: r.exp, vitals: r.exp || r.hp || r.mp, map: m, buff: deps.buffReads()[0] }; };
  const pushBuff = (a) => deps.brCore.setArea({ x: a.x / 100, y: a.y / 100, w: a.w / 100, h: a.h / 100 });
  const anchorOf = (id) => anchorName(id === "buff" ? "top-right" : "top-left");
  const setArea = (id, patch, label) => store.mutate(label + " " + id, (d) => { const a = d.watch.areas[id]; Object.assign(a, patch, { mode: "pinned" }); if (id === "buff") pushBuff(a); });
  function resizeNum(id, w, h) { const a = store.doc.watch.areas[id], r = resizeFromAnchor(a, anchorOf(id), w ?? a.w, h ?? a.h, { w: 100, h: 100 }, 1); setArea(id, { x: r1(r.x), y: r1(r.y), w: r1(r.w), h: r1(r.h) }, "Size"); }
  function ensure() {
    if (editor || !host.isConnected) return;
    editor = mountCanvasEditor(host, {
      aspect, label: "Watch areas on the game picture", animated: () => false, anchor: anchorOf, zoom: true, loupe: true, menu: (id) => { const a = store.doc.watch.areas[id]; return a ? [{ label: a.lock ? "Unlock" : "Lock", run: () => store.mutate("Lock area " + id, (d) => { d.watch.areas[id].lock = !a.lock; }) }, { label: "Reset to auto", run: () => store.mutate("Reset area " + id, (d) => { Object.assign(d.watch.areas[id], { ...AREA_DEFAULTS[id], mode: "auto" }); if (id === "buff") pushBuff(d.watch.areas.buff); }) }, { label: ui.hide.has(id) ? "Show" : "Hide", run: () => { if (ui.hide.has(id)) ui.hide.delete(id); else ui.hide.add(id); editor?.refresh(); c.redraw(); } }] : []; }, pictureMs: () => c.pictureMs(),
      picture: (ctx, w, h) => { const g = (() => { try { return deps.grab(); } catch { return null; } })(); if (g?.source) { try { ctx.drawImage(g.source, 0, 0, w, h); return; } catch { /* not drawable */ } } ctx.fillStyle = "#1c2733"; ctx.fillRect(0, 0, w, h); },
      items: (W, H) => { const r = recs(), o = {}; for (const a of WATCH_AREAS) { if (ui.hide.has(a.id)) continue; const b = areaBox(store.doc, a.id), px = (q) => ({ x: q.x / 100 * W, y: q.y / 100 * H, w: q.w / 100 * W, h: q.h / 100 * H }), fp = foundPart(a.id, r[a.id]); o[a.id] = { box: px(b), label: areaLabel(a.id, readLabel(r[a.id])), tone: a.tone, locked: store.doc.watch.areas[a.id].lock, inner: fp ? { box: px(fp.box), label: fp.label } : undefined }; } return o; },
      apply: (fx) => {
        if (fx.type === "select") { sel = fx.ids[0] || sel; c.redraw(); return; }
        if (fx.type === "set") { const s = editor.size(); store.mutate("Move area", (d) => { for (const [id, b] of Object.entries(fx.boxes)) { const a = d.watch.areas[id]; if (a.lock) continue; Object.assign(a, { x: r1(b.x / s.w * 100), y: r1(b.y / s.h * 100), w: r1(b.w / s.w * 100), h: r1(b.h / s.h * 100), mode: "pinned" }); if (id === "buff") pushBuff(a); } }); return; }
        if (fx.type === "undo") store.undo(); if (fx.type === "redo") store.redo();
      },
    });
    editor.select([sel]);
  }
  function areaCard() {
    const meta = areaById(sel), a = store.doc.watch.areas[sel], rec = recs()[sel]; if (!meta || !a) return nothing;
    const box = areaBox(store.doc, sel), found = isRead(rec), conf = rec?.confidence;
    const nf = (label, v, min, max, set) => fieldRow({ label, value: r1(v), def: r1(AREA_DEFAULTS[sel][label === "Across" ? "x" : label === "Down" ? "y" : label === "Width" ? "w" : "h"]), min, max, step: 0.1, unit: "%", id: `ws-${sel}-${label}`, onChange: set });
    const layout = sel === "map" ? deps.mapLayout() : null;
    return sectionCard({ key: "setup:area", title: meta.name + (sel === "vitals" ? " (HP, MP and EXP block)" : ""), hint: meta.how, store: c.sections, onToggle: () => c.redraw(),
      basic: html`<p class="note" role="status">${found ? `Read now: ${readLabel(rec) || "found"}${conf != null ? ` (${Math.round(conf * 100)} % sure)` : ""}` : "Not read yet."}${a.mode === "pinned" ? " Pinned by you." : " Automatic."}</p>
        ${layout !== null ? html`<p class="note">The map reader sees: <strong>${layoutWord(layout)}</strong></p>` : nothing}
        <div class="row"><button class="btn" type="button" @click=${() => { const t = recs()[sel]; c.toast(isRead(t) ? `${meta.name}: ${readLabel(t) || "found"}${t.confidence != null ? ` (${Math.round(t.confidence * 100)} % sure)` : ""}` : `${meta.name}: nothing read yet. Is the game window shared?`, { tone: isRead(t) ? "ok" : "warn" }); }}>Test read</button>
          <button class="btn" type="button" ?disabled=${a.mode === "auto"} @click=${() => store.mutate("Reset area " + sel, (d) => { Object.assign(d.watch.areas[sel], { ...AREA_DEFAULTS[sel], mode: "auto" }); if (sel === "buff") pushBuff(d.watch.areas.buff); })}>Reset to auto</button>
          <label class="opt"><input type="checkbox" .checked=${a.lock} @change=${(e) => store.mutate("Lock area " + sel, (d) => { d.watch.areas[sel].lock = e.target.checked; })}> Lock</label></div>`,
      advanced: html`${nf("Across", box.x, 0, 100, (v) => setArea(sel, { x: v }, "Move"))}${nf("Down", box.y, 0, 100, (v) => setArea(sel, { y: v }, "Move"))}${nf("Width", box.w, 1, 100, (v) => resizeNum(sel, v, null))}${nf("Height", box.h, 1, 100, (v) => resizeNum(sel, null, v))}
        <p class="note">${sel === "buff" ? "The Buff watch area grows and shrinks from its top right corner (buffs sit top right)." : "Resizes from the top left."}</p>` });
  }
  function screenCard() {
    const d = store.doc, ms = deps.readCost().readMs, eff = deps.monitor.status().readFps;
    return sectionCard({ key: "setup:capture", title: "Capture and parse rate", store: c.sections, onToggle: () => c.redraw(),
      basic: html`<label class="field">Parse rate<select class="select" @change=${(e) => store.mutate("Parse rate", (x) => { x.parseFps = e.target.value === "auto" ? 0 : Math.max(10, eff || 10); })}>
          <option value="auto" ?selected=${!d.parseFps}>Automatic (10 a second at least, up to 20)</option><option value="manual" ?selected=${!!d.parseFps}>Manual</option></select></label>
        ${d.parseFps ? numberField({ label: "Reads a second", value: d.parseFps, min: 10, max: 30, step: 1, unit: "/s", id: "ws-fps", onChange: (v) => store.mutate("Parse rate", (x) => { x.parseFps = clampFps(v); }) }) : nothing}
        <p class="note">The readers read ${eff ?? "?"} times a second; the picture stays at 1 a second. ${ms != null ? `One read takes ${ms.toFixed(1)} ms, about ${(costShare(ms, eff || 10) * 100).toFixed(1)} % of one core.` : "Share the game window to measure."}</p>${c.capHost}${["cCapture"].map(node)}`,
      advanced: numberField({ label: "Buff icon size", value: d.watch.iconPx, min: 8, max: 128, step: 1, unit: "px", id: "ws-icon", onChange: (v) => store.mutate("Icon size", (x) => { x.watch.iconPx = v; deps.brCore.setIconPx(v); }) }) });
  }
  /** The vitals reader settings and the map card sit next to the watch areas they belong to. */
  function readerCard() {
    const nodes = ["vitalsHost", "mapHost", "hotkeysHost"].map(node);
    return sectionCard({ key: "setup:readers", title: "Reader settings and shortcuts", hint: "How the HP, MP, EXP and map readers work. Most people never need to change these.", store: c.sections, basic: html`${nodes}` });
  }
  function list() {
    const r = recs();
    return html`<section class="ui-stack" aria-label="Watch areas"><h2>Watch areas</h2><ul class="ui-aura-list" aria-label="Watch areas">${WATCH_AREAS.map((a) => {
      const rec = r[a.id], on = !ui.hide.has(a.id), st = store.doc.watch.areas[a.id];
      return html`<li class=${"ui-aura" + (["hp", "mp", "exp"].includes(a.id) ? " ui-aura--child" : "")} data-selected=${String(a.id === sel)} data-on=${String(on)} @click=${() => { sel = a.id; editor?.select([a.id]); c.redraw(); }} @keydown=${(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sel = a.id; editor?.select([a.id]); c.redraw(); } }}>
        <input type="checkbox" .checked=${on} aria-label=${"Show " + a.name} @click=${(e) => e.stopPropagation()} @change=${(e) => { if (e.target.checked) ui.hide.delete(a.id); else ui.hide.add(a.id); editor?.refresh(); c.redraw(); }}>
        <span><button type="button" class="ui-aura__name ui-aura__pick" aria-pressed=${String(a.id === sel)}>${a.name}</button>${a.id === "vitals" ? html` <span class="ui-aura__kind">(HP, MP and EXP block)</span>` : nothing} <span class="ui-aura__kind">${st.lock ? "locked" : st.mode}${rec ? ` · ${foundPart(a.id, rec)?.label || (isRead(rec) ? "found" : "not found yet")}` : " · not found yet"}</span></span></li>`; })}</ul></section>`;
  }
  return {
    view() { return html`<div class="ui-cols"><div class="ui-cols__a">${areaCard()}</div>
      <div class="ui-cols__main"><div class="ui-stagewrap">${host}${shareCard(deps, ui, c.redraw)}</div></div>
      <div class="ui-cols__b">${screenCard()}</div>
      <div class="ui-cols__under"><div class="ui-cols__list">${list()}</div><div class="ui-cols__fx">${readerCard()}</div></div></div>`; },
    after() { ensure(); editor?.refresh(); }, show() { ensure(); editor?.refresh(); }, refresh() { editor?.refresh(); }, destroy() { editor?.destroy(); },
  };
}
