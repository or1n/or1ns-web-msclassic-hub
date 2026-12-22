// Maple Watch, Vitals tab: which parts of the overlay are on (buff alerts, HP alert, MP alert, the HP/MP/EXP readout individual or together)
// and how often the readers parse the shared game window (1 to 10 a second, with the measured cost). Saved on the hub (/api/overlay), applied live.
// The shared alert design is edited in the alert layout card; where the readout sits is set in the Overlay design card (same anchor, offset and scale options).
import { html, draw, nothing } from "/shared/js/view.mjs";
import { clampFps } from "/formulas/overlay-config.mjs";
import { fitFps, costShare } from "/formulas/parse-rate.mjs";
import { setFps, getFps, setBuffAlerts } from "/hub/js/parse-rate-store.mjs";

/** @param {HTMLElement} root
 * @param {{ getCost: () => { readMs: number | null }, hpmp: { config: () => any, setOn: (k: "hp" | "mp", on: boolean) => void }, readout: { get: () => { show: boolean, mode: string }, set: (p: { show?: boolean, mode?: string }) => void } }} o */
export function mountOverlayParts(root, { getCost, hpmp, readout }) {
  let cfg = { parts: { buffs: { on: true } }, parseFps: 5 }, state = "Loading…", timer = 0, note = "";
  const post = async (body) => {
    state = "Saving…"; view();
    try { const r = await fetch("/api/overlay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); state = r.ok ? `Saved ${new Date().toLocaleTimeString()}` : `Not saved (${r.status})`; }
    catch { state = "Not saved: the hub is not running"; }
    view();
  };
  const later = (body) => { clearTimeout(timer); timer = /** @type {any} */ (setTimeout)(() => post(body), 400); };
  /** What the page can really hold at the wanted rate: lowered (and said so) when one read is too slow. */
  function apply() {
    const ms = getCost().readMs, fit = fitFps(cfg.parseFps, ms ?? 0);
    setFps(fit.fps);
    note = fit.lowered ? `Lowered to ${fit.fps} a second: one read takes ${ms?.toFixed(1)} ms, and ${cfg.parseFps} a second would use more than half of one processor core.` : "";
    return fit;
  }
  const flag = (label, get, set) => html`<label class="opt"><input type="checkbox" .checked=${get()} @change=${(e) => { set(/** @type {any} */ (e.target).checked); view(); }}> ${label}</label>`;
  function view() {
    const h = hpmp.config(), ro = readout.get(), ms = getCost().readMs, eff = getFps(), share = ms != null ? costShare(ms, eff) : null;
    draw(html`<section class="tile-surface ui-stack" data-bento-def="1" aria-label="Overlay parts and parse rate">
      <h2>Overlay parts and parse rate</h2>
      <p class="note">Switch each part on or off. HP and MP alerts share the one alert layout with the buff alerts. The readout can show HP, MP and EXP together as one group or each on its own; its place and size are in the Overlay design card.</p>
      <span class="ui-savestate" role="status" data-state=${state.startsWith("Not") ? "error" : state === "Saving…" ? "saving" : "saved"}>${state}</span>
      <div class="ui-auto-grid ui-auto-grid--narrow">
        ${flag("Buff alerts", () => cfg.parts.buffs.on, (v) => { cfg.parts.buffs.on = v; setBuffAlerts(v); later({ parts: { buffs: { on: v } } }); })}
        ${flag("HP alert", () => h.hp.on, (v) => hpmp.setOn("hp", v))}
        ${flag("MP alert", () => h.mp.on, (v) => hpmp.setOn("mp", v))}
        ${flag("HP, MP and EXP readout", () => ro.show, (v) => readout.set({ show: v }))}
      </div>
      ${ro.show ? html`<label class="fld">Readout arrangement <select aria-label="Readout arrangement" @change=${(e) => { readout.set({ mode: /** @type {any} */ (e.target).value }); view(); }}>
        <option value="together" ?selected=${ro.mode === "together"}>Together as one group</option><option value="separate" ?selected=${ro.mode === "separate"}>Each of HP, MP and EXP on its own</option></select></label>` : nothing}
      <label class="fld">Parse rate: how often the game window is read
        <span class="ui-range"><input type="range" min="1" max="10" step="1" .value=${String(cfg.parseFps)} aria-label="Parse rate in reads a second"
          @input=${(e) => { cfg.parseFps = clampFps(/** @type {any} */ (e.target).value); apply(); view(); later({ parseFps: cfg.parseFps }); }}><output>${cfg.parseFps} a second</output></span></label>
      <p class="note" role="status">${ms != null ? html`Measured: one read takes ${ms.toFixed(1)} ms, about ${(share * 100).toFixed(1)} % of one processor core at ${eff} a second.` : "Share the game window to measure what a read costs."}</p>
      ${note ? html`<p class="note" role="alert">${note}</p>` : nothing}
    </section>`, root);
  }
  async function load() {
    try { const j = await (await fetch("/api/overlay")).json(); cfg = { parts: j.parts || cfg.parts, parseFps: clampFps(j.parseFps) }; state = "Loaded"; setBuffAlerts(cfg.parts.buffs.on); }
    catch { state = "The hub is not running: changes cannot be saved"; }
    apply(); view();
  }
  setInterval(() => { if (!root.hidden) { apply(); view(); } }, 2000);   // the cost shown and the rate that can be held follow the live reading
  view(); load();
  return { refresh: view, reload: load };
}
