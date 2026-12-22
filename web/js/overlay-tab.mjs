// The overlay tabs of Maple Watch: Setup (watch areas), Alerts, Vitals, Looks. One document (overlay v4, /api/overlay) shared by all four, one undo history,
// one autosave with the rev check. The session bar and the capture line sit on top of every tab. Sessions, Preset and Readers are separate page tabs.
import { html, render } from "/shared/js/view.mjs";
import { toast } from "/shared/js/feedback.mjs";
import { memoryStore } from "/shared/js/section-card.mjs";
import { createOverlayStore } from "/hub/js/overlay-store.mjs";
import { sessionBar, createCaptureLine, captureLine } from "/hub/js/overlay-bars.mjs";
import { shareChip } from "/hub/js/share-cta.mjs";
import { previewFps, previewLine, PREVIEW_MODES } from "/shared/js/preview-rate.mjs";
import { createValues, presetBuffs } from "/hub/js/overlay-values.mjs";
import { createSetupTab } from "/hub/js/watch-setup.mjs";
import { createElementsTab } from "/hub/js/elements-tab.mjs";
import { createLooksTab } from "/hub/js/looks-tab.mjs";
import { mergePanels } from "/formulas/overlay-v4-migrate.mjs";
import { addFromTemplate } from "/hub/js/element-presets.mjs";

export const OVERLAY_TABS = ["setup", "alerts", "vitals", "looks"];
const r1 = (v) => Math.round(v * 10) / 10;
/** @param {HTMLElement} root @param {any} deps profile, sessions, hpmp, monitor, brCore, setBuffAlerts, grab(), lastRead(), buffReads(), mapRead(), mapRecord(), mapInfo(), mapLayout(), readCost(), shareState(), askShare(), reading() */
export function mountOverlayTab(root, deps) {
  const { profile, sessions, hpmp, monitor, brCore } = deps;
  const ui = { sel: /** @type {string | null} */ (null), hide: new Set(), status: { state: "saving", text: "Loading…" } }, barHost = document.createElement("div"), capHost = document.createElement("div");
  let tab = "setup", adopted = false, q = 0, pmode = localStorage.getItem("mw.preview") || "auto";
  const pr = () => { const m = monitor.status(); return previewFps({ mode: pmode, pressure: m.pressure, shed: String(m.reason || "").startsWith("lower") ? 1 : 0, readMs: deps.readCost().readMs, readFps: m.readFps, hidden: document.hidden }); };
  const cap = createCaptureLine({ mon: monitor, frames: () => brCore.frameCount }), values = createValues({ reading: deps.reading, sessions, mapRead: deps.mapRead });
  const redraw = () => { if (!q) q = requestAnimationFrame(() => { q = 0; paint(); }); };
  const store = createOverlayStore({
    dry: new URLSearchParams(location.search).has("dry"),   // ?dry: edit and look, never save (browser checks)
    onChange: (s) => { ui.status = { state: s.status === "dirty" ? "saving" : s.status === "conflict" ? "error" : s.status, text: s.msg }; if (s.status === "conflict") toast(s.msg, { tone: "warn" }); syncOut(); redraw(); tabs[tab]?.refresh?.(); },
    after: (d) => { d.parts.buffs.on = d.elements.some((e) => e.kind === "alert" && e.on && e.trigger?.source === "buff"); },
  });
  const common = { wide: () => root.getBoundingClientRect().width >= 1250, pictureMs: () => { const f = pr().fps; return f ? 1000 / f : 1e9; }, store, ui, deps, toast, sections: memoryStore, redraw, values, grab: deps.grab, buffs: () => presetBuffs().map((b, i) => ({ id: b.id ?? i + 1, name: b.name })), cap, capHost, goto: (t) => { location.hash = "#" + t; } };
  const tabs = { setup: createSetupTab(common), alerts: createElementsTab(common, "alert"), vitals: createElementsTab(common, "panel"), looks: createLooksTab(common) };
  /** The old systems follow the document: buff alerts on/off, the HP and MP alerts of the profile, the parse rate, the buff area of the readers. */
  function syncOut() {
    const d = store.doc; if (!store.state.loaded) return;
    const A = d.watch.areas, fr = (k) => (A[k].mode === "pinned" ? { x: A[k].x / 100, y: A[k].y / 100, w: A[k].w / 100, h: A[k].h / 100 } : null);
    deps.setVitalsAreas?.({ vitals: fr("vitals"), exp: fr("exp") }); deps.setMapHint?.(fr("map")); deps.setBuffAlerts(d.parts.buffs.on); monitor.setSetting(d.parseFps);
    for (const k of /** @type {const} */ (["hp", "mp"])) { const e = d.elements.find((x) => x.kind === "alert" && x.trigger?.source === k && x.trigger.when === "below"); if (e) { const c = hpmp.config()[k], below = Math.max(1, Math.min(99, Math.round(e.trigger.pct))); if (c.on !== e.on || c.below !== below) hpmp.change(k, { on: e.on, below }); } }
  }
  /** First load: what the profile already had (HP/MP alerts, the buff area) is kept, so nothing set before disappears. */
  function adopt() {
    if (adopted || !store.state.loaded) return; adopted = true; const A = brCore.AREA, d = store.doc, need = [];
    for (const k of /** @type {const} */ (["hp", "mp"])) if (hpmp.config()[k].on && !d.elements.some((e) => e.kind === "alert" && e.trigger?.source === k)) need.push(k);
    const b = d.watch.areas.buff, whole = b.mode === "auto" && b.w >= 100 && b.h >= 100;
    const panels = d.elements.filter((e) => e.kind === "panel").length;
    if (panels > 1) { store.mutate("Merge panels", (x) => { Object.assign(x, mergePanels(x)); }); toast("Your separate panels are now one Vitals panel. Undo brings them back.", { tone: "info", action: { label: "Undo", run: () => store.undo() } }); }
    if (need.length || whole) { store.mutate("Import settings", (x) => { for (const k of need) { const e = addFromTemplate(x, k === "hp" ? "hp-low" : "mp-low"); if (e) e.trigger.pct = hpmp.config()[k].below; } if (whole) Object.assign(x.watch.areas.buff, { x: r1(A.x * 100), y: r1(A.y * 100), w: r1(A.w * 100), h: r1(A.h * 100), mode: "pinned" }); }); store.history.reset(); }
    ui.sel ||= store.doc.elements.find((e) => e.kind === "alert")?.id ?? null;
  }
  function show(id = tab) { tab = OVERLAY_TABS.includes(id) ? id : "setup"; tickBars(); redraw(); tabs[tab].show?.(); }
  function paint() {
    const t = tabs[tab];
    render(html`<div class="ui-stack">${barHost}<div class="row"><span class="ui-savestate" role="status" data-state=${ui.status.state}>${ui.status.text}</span>${shareChip(deps, ui, cap())}
        <label class="field">Preview smoothness<select class="select" @change=${(e) => { pmode = e.target.value; localStorage.setItem("mw.preview", pmode); redraw(); }}>${PREVIEW_MODES.map((m) => html`<option value=${m} ?selected=${m === pmode}>${{ auto: "Auto", low: "Low (1/s)", smooth: "Smooth" }[m]}</option>`)}</select></label><span class="note">${previewLine(pr())}</span></div>
      ${store.state.loaded ? t.view() : html`<p class="note" role="status">${ui.status.text}</p>`}</div>`, root);
    if (store.state.loaded) t.after?.();
  }
  function tickBars() {
    render(sessionBar({ snap: sessions.snapshot(), map: deps.mapInfo(), profile, act: { start: () => sessions.start(), pause: () => sessions.togglePause(), reset: () => sessions.quickReset(), stop: () => sessions.stop() } }), barHost);
    render(captureLine(cap(), deps.readCost().readMs, null), capHost);
  }
  setInterval(() => { if (root.closest("[hidden]")) return; tickBars(); redraw(); }, 1000);
  (async () => { paint(); tickBars(); await Promise.all([store.load(), hpmp.load()]); adopt(); syncOut(); redraw(); })();
  return { show, reload: () => store.reloadIfClean().then(redraw), store };
}
