// Shortcuts section of Maple Watch (M13): every action, its key, click-and-press to change, reset to default, clash warning, save feedback.
// The one config lives in the hub (/api/hotkeys); other panels read it through hotkeyKeys() / hotkeyMatch() and refresh on the "mw-hotkeys" event.
import { html, draw, nothing } from "/shared/js/view.mjs";
import { keyCaptureHandler, comboFromEvent } from "/shared/js/key-capture.mjs";
// The action list and defaults come from GET /api/hotkeys (the maths of key combos stays on the server, which also validates on save).
/** @type {{ id: string, label: string, def: string }[]} */
let ACTIONS = [
  { id: "reset", label: "Reset session counters", def: "Ctrl+Shift+R" },
  { id: "pause", label: "Pause or resume the session", def: "Ctrl+Shift+P" },
  { id: "panic", label: "Panic: switch key sending off", def: "Ctrl+Shift+Pause" },
];
/** @type {Record<string, string>} */
let DEFAULTS = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def]));
/** ids that share a key with another action (a quick warning while typing; the hub refuses the save too). */
const clashes = (/** @type {Record<string, string>} */ d) => {
  /** @type {Record<string, string[]>} */
  const by = {};
  for (const id of Object.keys(d)) (by[d[id]] ||= []).push(id);
  return Object.values(by).filter((ids) => ids.length > 1);
};

let keys = { ...DEFAULTS };
/** The keys now in force (always complete: defaults for anything unset). */
export const hotkeyKeys = () => keys;
/** The action id whose key this keydown event is, or "". */
export const hotkeyMatch = (e) => { const c = comboFromEvent(e); return c ? Object.keys(keys).find((id) => keys[id] === c) || "" : ""; };
export async function loadHotkeys(profile) {
  try { const r = await fetch(`/api/hotkeys?profile=${encodeURIComponent(profile)}`); if (r.ok) { const j = await r.json(); if (Array.isArray(j.actions) && j.actions.length) { ACTIONS = j.actions; DEFAULTS = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def])); } keys = { ...DEFAULTS, ...j.keys }; dispatchEvent(new Event("mw-hotkeys")); } } catch { /* hub down: defaults stay */ }
  return keys;
}

/** @param {HTMLElement} root @param {{ profile: string }} o */
export function mountHotkeys(root, { profile }) {
  let draft = { ...keys }, status = { text: "Loading…", state: "saving" }, why = "", timer = 0;
  const NAME = Object.fromEntries(ACTIONS.map((a) => [a.id, a.label]));
  async function reload() { await loadHotkeys(profile); draft = { ...keys }; status = { text: "Saved", state: "saved" }; view(); }
  async function save() {
    if (clashes(draft).length) { status = { text: "Not saved: two actions use the same key", state: "error" }; return view(); }
    try {
      const r = await fetch("/api/hotkeys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, ...draft }) });
      if (r.ok) { keys = { ...DEFAULTS, ...(await r.json()).keys }; status = { text: "Saved: MWatch and this page use it now", state: "saved" }; dispatchEvent(new Event("mw-hotkeys")); }
      else status = { text: `Not saved: ${(await r.json().catch(() => ({}))).error || r.status}`, state: "error" };
    } catch { status = { text: "Not saved: the hub is not running", state: "error" }; }
    view();
  }
  const set = (id, combo) => {
    const c = combo || DEFAULTS[id];
    draft = { ...draft, [id]: c }; why = combo ? "" : `${NAME[id]} is back at its default`;
    status = { text: "Saving…", state: "saving" }; view(); clearTimeout(timer); timer = /** @type {any} */ (setTimeout)(save, 400);
  };
  function view() {
    const clash = clashes(draft).flat();
    draw(html`<section class="tile-surface ui-stack" data-bento-def="1" data-closed aria-label="Shortcuts">
      <h2>Shortcuts</h2>
      <p class="note">Click a box, then press the key or combination you want. Esc or Backspace puts the default back. The page and MWatch both use these.</p>
      <div class="ui-auto-grid">${ACTIONS.map((a) => html`<div class="field">
        <label for=${"hk-" + a.id}>${a.label}</label>
        <div class="ui-row">
          <input id=${"hk-" + a.id} class="input ui-keycap" readonly .value=${draft[a.id]} aria-invalid=${String(clash.includes(a.id))} aria-label=${a.label + " key"}
            title="Click, then press the key. Default: ${a.def}" @keydown=${keyCaptureHandler((c) => set(a.id, c))}>
          <button class="btn" type="button" ?disabled=${draft[a.id] === a.def} @click=${() => set(a.id, "")}>Default (${a.def})</button>
        </div>
        ${clash.includes(a.id) ? html`<p class="err" role="alert">Another action uses this key too</p>` : nothing}
      </div>`)}</div>
      ${why ? html`<p class="note">${why}</p>` : nothing}
      <span class="ui-savestate" role="status" data-state=${status.state}>${status.text}</span>
    </section>`, root);
  }
  view(); reload();
  return { reload };
}
