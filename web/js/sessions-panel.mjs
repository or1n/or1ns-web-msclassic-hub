// Sessions tab (M7): start (map from the minimap reader), stop, Quick reset (button and its configurable key), live EXP per hour, elapsed time and drops per map.
// While a session runs, EXP gained (a delta of the reader's EXP number) and drops are batched and posted to /api/sessions/tick at most once per second.
import { html, draw, nothing } from "/shared/js/view.mjs";
import { hotkeyKeys, hotkeyMatch, loadHotkeys } from "/hub/js/hotkeys-panel.mjs";

const clock = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
/** @param {HTMLElement} root @param {{ profile: string, currentMap: () => { id?: number | null, name: string } }} o */
export function mountSessions(root, { profile, currentMap }) {
  let rows = [], msg = "", err = "", busy = false;
  let run = null, fetchedAt = 0, paused = false, manualMap = "";               // the running session as the hub last reported it, and when
  let lastExp = null, pendExp = 0, pendDrops = [], flushing = false;
  const post = async (path, body) => {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, ...body }) });
    return r;
  };
  async function act(path, body, done) {
    busy = true; msg = "Working…"; err = ""; view();
    try { const r = await post(path, body); if (!r.ok) { err = `Failed (${r.status})`; msg = ""; } else msg = done; }
    catch { err = "The hub is not running"; msg = ""; }
    busy = false; paused = false; lastExp = null; pendExp = 0; pendDrops = []; await load();
  }
  const start = () => { const m = currentMap(); paused = false; return act("/api/sessions/start", { ...(Number.isInteger(m.id) && m.name ? { mapId: m.id } : {}), mapName: m.name || manualMap.trim().slice(0, 80) || "Unknown map" }, "Started"); };
  const stop = () => act("/api/sessions/stop", {}, "Stopped");
  // Pause / resume (AFK, repotting): while paused no EXP or drops are sent. The server routes may not exist yet; the page then pauses on its own side.
async function setPause(on) {
  if (!run || busy) return; paused = on; pendExp = 0; pendDrops = []; lastExp = null; err = ""; msg = on ? "Paused" : "Resumed"; view();
  try { const r = await post(on ? "/api/sessions/pause" : "/api/sessions/resume", {}); if (r.status === 404) msg += " (this page only: the hub has no pause route yet)"; else if (!r.ok) err = `Pause not saved on the hub (${r.status})`; else await load(); } catch { err = "The hub is not running"; }
  view();
}
const togglePause = () => setPause(!paused);
const quickReset = () => { if (run) act("/api/sessions/reset", {}, "Reset: EXP per hour, time and drops are zero"); };
  async function load() {
    try {
      const r = await fetch(`/api/sessions?profile=${encodeURIComponent(profile)}&limit=50`);
      if (r.ok) { rows = (await r.json()).sessions || []; run = rows.find((s) => !s.endedAt) || null; if (run && run.paused != null) paused = !!run.paused; fetchedAt = Date.now(); } else err = `Could not load (${r.status})`;
    } catch { err = "The hub is not running"; }
    view();
  }
  /** The reader's latest numbers (every 100 ms). Only the growth of the EXP number counts; a drop (level-up, death) just moves the baseline. */
  function onReading(r) {
    if (!run || paused || !r?.exp || !Number.isFinite(r.exp.cur)) return;
    if (lastExp !== null && r.exp.cur > lastExp) pendExp += Math.round(r.exp.cur - lastExp);
    lastExp = r.exp.cur;
  }
  /** Drops from a drop reader: [{ itemId, qty }]. */
  function addDrops(list) { if (run && !paused) for (const d of list || []) if (Number.isInteger(d.itemId) && d.qty > 0) pendDrops.push({ itemId: d.itemId, qty: d.qty }); }
  async function flush() {
    if (!run || paused || flushing || (!pendExp && !pendDrops.length)) return;
    flushing = true; const exp = pendExp, drops = pendDrops.splice(0, 50); pendExp = 0;
    try { const r = await post("/api/sessions/tick", { ...(exp ? { exp: Math.min(exp, 2000000000) } : {}), ...(drops.length ? { drops } : {}) }); if (r.ok) { const j = await r.json(); if (j.session) { run = j.session; fetchedAt = Date.now(); } } else { pendExp += exp; pendDrops.unshift(...drops); } }
    catch { pendExp += exp; pendDrops.unshift(...drops); }
    flushing = false;
  }
  const liveSecs = () => (run ? run.seconds + (Date.now() - fetchedAt) / 1000 : 0);
  const livePerHour = () => { const s = liveSecs(), e = (run?.exp || 0) + pendExp; return s >= 1 ? Math.round((e * 3600) / s) : 0; };
  const dropsPerMap = () => { const m = new Map(); for (const s of rows) { const n = (s.drops || []).reduce((a, d) => a + d.qty, 0), k = s.mapName || "?"; m.set(k, (m.get(k) || 0) + n); } return [...m.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 20); };
  function view() {
    const cur = currentMap();
    draw(html`<section class="tile-surface ui-stack" aria-label="Sessions">
      <h2>Training sessions</h2>
      <p class="note">One session = one stretch of training on a map. Start reads the map from the minimap name (${cur.name || "not read yet"}). Quick reset (${hotkeyKeys().reset} while this page is in front) zeroes EXP per hour, time and drops. Pause (${hotkeyKeys().pause}) stops counting while you are away.</p>
      <div class="row">
        <button class="btn btn--primary btn--lg" type="button" ?disabled=${busy || !!run} @click=${start}>Start session</button>
        <button class="btn btn--danger btn--lg" type="button" ?disabled=${busy || !run} title="Zeroes EXP per hour, time and drops of the running session (${hotkeyKeys().reset})" @click=${quickReset}>Quick reset</button>
        <button class="btn btn--lg" type="button" ?disabled=${busy || !run} aria-pressed=${String(paused)} title="Pause for AFK or repotting: no EXP or drops are counted (${hotkeyKeys().pause})" @click=${togglePause}>${paused ? "Resume" : "Pause"}</button>
        <button class="btn btn--lg" type="button" ?disabled=${busy || !run} @click=${stop}>Stop</button>
        <span class="note" role="status">${run ? `${paused ? "PAUSED on" : "Running on"} ${run.mapName || "an unknown map"}` : "No session running"} ${msg}</span>
        ${!cur.name && !run ? html`<label class="field">Map (not read yet) <input class="input" maxlength="80" .value=${manualMap} @input=${(e) => { manualMap = e.target.value; }}></label>` : nothing}
      </div>
      ${err ? html`<p class="err" role="alert">${err}</p>` : nothing}
      <div class="ui-stat-row" aria-live="off">
        <div class="ui-stat"><span class="ui-stat__label">EXP per hour</span><span class="ui-stat__value" id="ssPerHour">${run ? livePerHour().toLocaleString() : "-"}</span></div>
        <div class="ui-stat"><span class="ui-stat__label">Elapsed</span><span class="ui-stat__value" id="ssElapsed">${run ? clock(liveSecs()) : "-"}</span></div>
        <div class="ui-stat"><span class="ui-stat__label">EXP gained</span><span class="ui-stat__value" id="ssExp">${run ? ((run.exp || 0) + pendExp).toLocaleString() : "-"}</span></div>
        <div class="ui-stat"><span class="ui-stat__label">Drops</span><span class="ui-stat__value">${run ? (run.drops || []).reduce((n, d) => n + d.qty, 0) : "-"}</span></div>
      </div>
      <div class="ui-flow-grid ui-flow-grid--wide-first"><div class="ui-stack"><h3>Sessions</h3>
      ${rows.length ? html`<div class="data-table data-table--fit"><table><thead><tr><th>Map</th><th class="num">Time</th><th class="num">EXP / hour</th><th class="num">EXP</th><th class="num">Drops</th></tr></thead>
        <tbody>${rows.map((s) => html`<tr><td>${s.mapName || "?"}</td><td class="num">${clock(s.seconds || 0)}</td><td class="num">${(s.expPerHour || 0).toLocaleString()}</td><td class="num">${(s.exp || 0).toLocaleString()}</td><td class="num">${(s.drops || []).reduce((n, d) => n + d.qty, 0)}</td></tr>`)}</tbody></table></div>`
        : html`<p class="empty-state">No sessions yet. Press Start session when you begin training.</p>`}</div>
      <div class="ui-stack"><h3>Drops per map</h3>
      ${dropsPerMap().length ? html`<div class="data-table data-table--fit"><table><thead><tr><th>Map</th><th class="num">Drops</th></tr></thead><tbody>${dropsPerMap().map(([m, n]) => html`<tr><td>${m}</td><td class="num">${n}</td></tr>`)}</tbody></table></div>` : html`<p class="empty-state">No drops recorded yet.</p>`}</div></div>
    </section>`, root);
  }
  // live numbers once a second (only the three counters are touched, not the whole view); the batch goes out at the same pace
  setInterval(() => {
    flush();
    if (!run || root.closest("[hidden]")) return;
    for (const [id, v] of [["ssPerHour", livePerHour().toLocaleString()], ["ssElapsed", clock(liveSecs())], ["ssExp", ((run.exp || 0) + pendExp).toLocaleString()]]) { const el = root.querySelector("#" + id); if (el) el.textContent = v; }
  }, 1000);
  addEventListener("keydown", (e) => { const a = hotkeyMatch(e); if (a === "reset") { e.preventDefault(); quickReset(); } else if (a === "pause") { e.preventDefault(); togglePause(); } });
  addEventListener("mw-hotkeys", () => view());
  loadHotkeys(profile);
  view(); load();
  /** For the Overlay tab's session bar: the same actions and live numbers, no second copy of the logic. */
  const subs = new Set();
  const snapshot = () => ({ startedAt: run?.startedAt ? Date.parse(run.startedAt) || Number(run.startedAt) || null : null, running: !!run, paused: !!run && (paused || !!run.paused), busy, msg, err, map: run?.mapName || currentMap().name || "", secs: liveSecs(), perHour: livePerHour(), exp: run ? (run.exp || 0) + pendExp : 0, clock: clock(liveSecs()) });
  setInterval(() => { for (const f of subs) f(snapshot()); }, 1000);
  return { load, onReading, addDrops, snapshot, start, stop, togglePause, quickReset, subscribe: (f) => { subs.add(f); return () => subs.delete(f); } };
}
