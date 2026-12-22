// Alerts tab, HP and MP (Maple Watch M4): on/off, threshold %, potion picture, key and text, loaded and saved through /api/alerts/hpmp.
// The page's own alert state uses formulas/watch-threshold.mjs (stepThreshold), the same step as the buff alerts: alert below the threshold,
// cleared on the first reading at or above it. onReading is called on every read (about every 100 ms) by the vitals reader.
import { html, draw, nothing } from "/shared/js/view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { stepThreshold, pctOf, IDLE } from "/formulas/watch-threshold.mjs";

const NAMES = { hp: "HP", mp: "MP" };
const clear = (buff) => fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clear: true, buff }) }).catch(() => {});
const raise = (buff, c) => fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: c.text, buff, icon: c.icon ? new URL(c.icon, location.href).href : "", key: c.key, hold: true }) }).catch(() => {});

/** @param {HTMLElement} root @param {{ profile: string, onLog?: (t: string) => void, onChange?: () => void }} o */
export function mountHpMpAlerts(root, { profile, onLog, onChange }) {
  let cfg = { hp: { on: false, below: 30, itemId: 0, icon: "", key: "", text: "Low HP" }, mp: { on: false, below: 20, itemId: 0, icon: "", key: "", text: "Low MP" } };
  let status = { text: "Loading…", state: "saving" };
  const picks = { hp: { q: "", items: [], err: "" }, mp: { q: "", items: [], err: "" } };
  const live = { hp: IDLE, mp: IDLE }, timers = { save: 0, hp: 0, mp: 0 };
  const buffOf = (k) => "hpmp:" + k;

  async function load() {
    try {
      const r = await fetch(`/api/alerts/hpmp?profile=${encodeURIComponent(profile)}`);
      if (!r.ok) status = { text: `Not loaded (${r.status})`, state: "error" }; else { cfg = await r.json(); status = { text: "Loaded", state: "saved" }; }
    } catch { status = { text: "Not loaded: the hub is not running", state: "error" }; }
    view(); for (const k of ["hp", "mp"]) search(k);
  }
  async function save() {
    status = { text: "Saving…", state: "saving" }; view();
    try {
      const r = await fetch("/api/alerts/hpmp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, hp: cfg.hp, mp: cfg.mp }) });
      if (r.ok) { const j = await r.json(); cfg = { hp: j.hp, mp: j.mp }; status = { text: `Saved ${new Date().toLocaleTimeString()}`, state: "saved" }; }
      else { const j = await r.json().catch(() => ({})); status = { text: `Not saved (${r.status}${j.error ? ": " + j.error : ""})`, state: "error" }; }
    } catch { status = { text: "Not saved: the hub is not running", state: "error" }; }
    view();
  }
  const change = (k, patch) => {
    cfg = { ...cfg, [k]: { ...cfg[k], ...patch } }; status = { text: "Saving…", state: "saving" }; view();
    clearTimeout(timers.save); timers.save = /** @type {any} */ (setTimeout)(save, 500);
    if (patch.on === false && live[k].on) { live[k] = IDLE; clear(buffOf(k)); }
  };
  async function search(k) {
    const p = picks[k];
    try { const r = await fetch(`/api/watch/restore-items?kind=${k}&q=${encodeURIComponent(p.q)}`); p.err = r.ok ? "" : `Could not load the list (${r.status})`; p.items = r.ok ? (await r.json()).items || [] : []; }
    catch { p.err = "The hub is not running"; p.items = []; }
    view();
  }
  const setKey = (k, e) => {
    if (e.key === "Tab") return; e.preventDefault();
    change(k, { key: e.key === "Escape" || e.key === "Backspace" ? "" : e.key.length === 1 ? e.key.toUpperCase() : e.key });
  };
  const editor = (k) => {
    const c = cfg[k], p = picks[k], sh = (e) => /** @type {any} */ (e.target);
    return html`<section class="tile-surface ui-stack" aria-label=${NAMES[k] + " alert"}>
      <h2>${NAMES[k]} alert</h2>
      <label class="opt"><input type="checkbox" .checked=${c.on} @change=${(e) => change(k, { on: sh(e).checked })}> Alert when ${NAMES[k]} is low</label>
      <label class="field">Alert below <span class="ui-range"><input type="range" min="1" max="99" step="1" .value=${String(c.below)} aria-label=${NAMES[k] + " threshold percent"}
        @input=${(e) => change(k, { below: Number(sh(e).value) })}><output>${c.below} %</output></span></label>
      <div class="ui-auto-grid ui-auto-grid--narrow">
        <label class="field">Text <input class="input" .value=${c.text} maxlength="40" @input=${(e) => change(k, { text: sh(e).value })}></label>
        <label class="field">Key to press <input class="input ui-keycap" readonly .value=${c.key === " " ? "Space" : c.key} placeholder="click, press key" aria-label=${NAMES[k] + " key"}
          title="Click, then press the key you use for the potion. Backspace or Esc clears it." @keydown=${(e) => setKey(k, e)}></label>
      </div>
      <h3>Picture ${c.itemId ? itemIcon({ icon: c.icon }, { size: 24 }) : nothing}</h3>
      <label class="field">Find a potion <input class="input" type="search" placeholder="Search ${NAMES[k]} potions" .value=${p.q}
        @input=${(e) => { p.q = sh(e).value; clearTimeout(timers[k]); timers[k] = /** @type {any} */ (setTimeout)(() => search(k), 250); }}></label>
      ${p.err ? html`<p class="err" role="alert">${p.err}</p>` : nothing}
      <div class="ui-pick-grid">${p.items.map((i) => html`<button type="button" class="ui-pick" aria-pressed=${String(c.itemId === i.id)} @click=${() => change(k, { itemId: i.id, icon: i.icon })}>
        ${itemIcon({ icon: i.icon, name: i.name }, { size: 40 })}<span class="ui-pick__name">${i.name}</span><span class="ui-pick__sub">${i.hpPct || i.mpPct ? (i.hpPct || i.mpPct) + " %" : (i.hp || i.mp) + " " + NAMES[k]}</span></button>`)}</div>
      ${p.items.length ? nothing : html`<p class="note">No potion found.</p>`}
    </section>`;
  };
  function view() {
    draw(html`<section class="tile-surface ui-stack" data-bento-def="1" aria-label="HP and MP alerts">
      <h2>HP and MP alerts</h2>
      <p class="note">The alert shows when the bar drops below your limit and goes away at once when it is above it again. The page checks about ten times a second. Changes are saved by themselves.</p>
      <span class="ui-savestate" role="status" data-state=${status.state}>${status.text}</span>
      <div class="ui-auto-grid ui-auto-grid--wide">${editor("hp")}${editor("mp")}</div>
    </section>`, root);
    onChange?.();
  }
  /** One reading of the status bar (about every 100 ms): the same step as the buff alerts. */
  function onReading(r, now = Date.now()) {
    for (const k of ["hp", "mp"]) {
      const c = cfg[k]; if (!c.on || !r?.[k]) continue;
      const res = stepThreshold(live[k], { reading: pctOf(r[k].cur, r[k].max), below: c.below, now });
      live[k] = res.state;
      if (res.event === "on") { onLog?.(`${NAMES[k]} below ${c.below} %`); raise(buffOf(k), c); } else if (res.event === "off") { onLog?.(`${NAMES[k]} back above ${c.below} %`); clear(buffOf(k)); }
    }
  }
  view(); load();
  return { onReading, setOn: (k, on) => change(k, { on }), state: () => ({ hp: live.hp.on, mp: live.mp.on }), reload: load, config: () => cfg };
}
