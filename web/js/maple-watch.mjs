// Maple Watch: one page for the buff reader, the HP / MP / EXP reader, the rules and the map clock.
// ONE screen share (the Buffs reader owns the picker, the others read a copy: watch-bus.mjs) and ONE settings record per profile
// (formulas/watch-settings.mjs, saved under msclassic.maplewatch.v1.<profile>; central-store.mjs syncs it to the hub).
import "/hub/js/buff-reader.mjs";
import { html, draw, nothing } from "/shared/js/view.mjs";
import { cached } from "/shared/js/data-cache.mjs";
import { drawProgress } from "/shared/js/lazy-section.mjs";
import { pagePrefetch } from "/shared/js/prefetch-queue.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { shareBus } from "/hub/js/watch-bus.mjs";
import { mountVitals, attachShare, detachShare, fullFrame, readCost, setAreas as setVitalsAreas, lastRead as readRecords } from "/hub/js/vitals-reader.mjs";
import { buffReads } from "/hub/js/br-match2.mjs";
import { mountOverlayTab } from "/hub/js/overlay-tab.mjs";
import { startCaptureMonitor } from "/hub/js/capture-monitor.mjs";
import * as brCore from "/hub/js/br-core.mjs";
import { onFps, onShed, getShed, getFps, setBuffAlerts } from "/hub/js/parse-rate-store.mjs";
import { periodMs, mapFps } from "/formulas/parse-rate.mjs";
import { createMapReader } from "/hub/js/map-reader.mjs";
import { normalize, normalizeRule, keyFor, fromOldVitals, AREAS } from "/formulas/watch-settings.mjs";
import { evaluate, freshState } from "/formulas/watch-rules.mjs";
import { initTabs } from "/hub/js/watch-tabs.mjs";
import { settleLayout } from "/shared/js/layout-settle.mjs";
import { createHpMp } from "/hub/js/overlay-hpmp.mjs";
import { mountSessions } from "/hub/js/sessions-panel.mjs";
import { mountHotkeys } from "/hub/js/hotkeys-panel.mjs";
import { indexMaps, matchMap, createMapClock } from "/formulas/map-name.mjs";

const $ = (id) => document.getElementById(id);
const profile = (() => { try { return new URLSearchParams(location.search).get("profile") || localStorage.getItem("msclassic.maplewatch.profile") || "default"; } catch { return "default"; } })();
const KEY = keyFor(profile), PROFILE_ID = KEY.split(".").pop();
let settings = (() => {
  try { const raw = localStorage.getItem(KEY); if (raw) return normalize(JSON.parse(raw)); const old = localStorage.getItem("msclassic.vitals.v1"); return old ? fromOldVitals(JSON.parse(old)) : normalize(null); } catch { return normalize(null); }
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage full: the change lasts until the page closes */ } };
const rulesState = freshState(); let log = [];
const note = (t) => { log = [`${new Date().toLocaleTimeString()}  ${t}`, ...log].slice(0, 8); renderRules(); };

let lastReading = null;
// ---- one share: whoever owns the picker, the vitals reader gets a copy of the stream
shareBus.on((stream) => { if (stream) { attachShare(stream); loadMaps().then(() => mapReader.start()); } else { detachShare(); mapReader.stop(); } });

// ---- HP, MP and EXP
mountVitals($("vitalsHost"), {
  requestShare: () => shareBus.ask.share(), requestStop: () => shareBus.ask.stop(),
  vitals: () => settings.vitals, setVitals: (v) => { settings.vitals = { ...settings.vitals, ...v }; save(); },
  extra: () => { const m = mapReader.current, ss = sessions?.snapshot?.(); return { map: m ? { name: m.name, confidence: m.confidence } : undefined, session: ss ? { state: !ss.running ? "stopped" : ss.paused ? "paused" : "running", startedAt: ss.startedAt, elapsedMs: Math.round(ss.secs * 1000) } : undefined }; },
  onTick: (r, now) => { lastReading = r; hpmp.onReading(r, now); sessions.onReading(r); },   // every read, about 100 ms
  onReading: (r, now) => {
    const { alerts, presses, cleared } = evaluate(settings.rules, r, rulesState, now);
    for (const a of alerts) { const text = `${a.area.toUpperCase()} below ${a.below}${a.mode === "pct" ? " %" : ""}`; note(text); postAlert({ text, buff: "rule:" + a.id }); }
    for (const c of cleared) postAlert({ clear: true, buff: "rule:" + c.id });
    // Key presses are decided here; MWatch sends them only if its own key switch is on, the game is in front and its rate limit allows.
    for (const p of presses) {
      fetch("/api/mwatch/sendkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: p.key, rule: p.id }) })
        .then((r) => r.json().catch(() => ({})).then((j) => note(r.ok ? `asked MWatch to press ${p.key} (${p.area.toUpperCase()})` : `press ${p.key} not sent: ${j.error || r.status}`)))
        .catch(() => note(`press ${p.key} not sent: hub not reachable`));
    }
  },
});
function postAlert(body) { fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {}); }

// ---- rules
const rulesRoot = $("rulesHost");
const setRules = (fn) => { fn(settings.rules); settings = normalize(settings); save(); renderRules(); };
function ruleView(r) {
  const upd = (patch) => setRules((x) => { const i = x.list.findIndex((q) => q.id === r.id); x.list[i] = normalizeRule({ ...x.list[i], ...patch }); });
  const num = (e) => Number(/** @type {any} */ (e.target).value);
  return html`<div class="rule">
    <label>Area <select @change=${(e) => upd({ area: /** @type {any} */ (e.target).value })}>${AREAS.map((a) => html`<option value=${a} ?selected=${r.area === a}>${a.toUpperCase()}</option>`)}</select></label>
    <label>Below <select @change=${(e) => upd({ mode: /** @type {any} */ (e.target).value })}><option value="pct" ?selected=${r.mode === "pct"}>a percent</option><option value="value" ?selected=${r.mode === "value"}>a value</option></select></label>
    <label>${r.mode === "pct" ? "Percent" : "Value"} <input type="number" min="0" .value=${String(r.below)} @change=${(e) => upd({ below: num(e) })}></label>
    <label class="opt"><input type="checkbox" .checked=${r.on} @change=${(e) => upd({ on: /** @type {any} */ (e.target).checked })}> On</label>
    <label class="opt"><input type="checkbox" .checked=${r.alert} @change=${(e) => upd({ alert: /** @type {any} */ (e.target).checked })}> Alert</label>
    <label class="opt"><input type="checkbox" .checked=${r.press.enabled} @change=${(e) => upd({ press: { ...r.press, enabled: /** @type {any} */ (e.target).checked } })}> Press a key</label>
    <label>Key <input .value=${r.press.key} maxlength="12" size="6" @change=${(e) => upd({ press: { ...r.press, key: /** @type {any} */ (e.target).value } })}></label>
    <label>Cool-down s <input type="number" min="1" max="600" .value=${String(r.press.cooldownMs / 1000)} @change=${(e) => upd({ press: { ...r.press, cooldownMs: num(e) * 1000 } })}></label>
    <button @click=${() => setRules((x) => { x.list = x.list.filter((q) => q.id !== r.id); })}>Remove</button>
  </div>`;
}
function renderRules() {
  const R = settings.rules;
  draw(html`<section class="tile-surface" data-bento-def="1" data-closed aria-label="Rules">
    <h2>Rules</h2>
    <p class="note">Each rule watches one number from the status bar. Below your limit it raises the alert (drawn by MWatch over the game, and here). Nothing is pressed unless you switch key presses on below.</p>
    ${R.list.length ? R.list.map(ruleView) : html`<p class="note">No rules yet. Add one: for example HP below 30 %.</p>`}
    <div class="row"><button class="primary" @click=${() => setRules((x) => { if (x.list.length < 12) x.list.push(normalizeRule({})); })}>Add a rule</button></div>
    <div class="risk" role="note"><label class="opt"><input type="checkbox" .checked=${R.keysEnabled} @change=${(e) => setRules((x) => { x.keysEnabled = /** @type {any} */ (e.target).checked; })}>
      <b>Allow key presses (stop switch, off by default)</b></label>
      <p class="note">Risk: a key press is the same as you pressing the key. It only ever goes to your own game window, only for rules that have "Press a key" on, and never faster than the rule's cool-down. Many games forbid automated input in their rules; use it only where yours allows it and at your own risk. Untick this to stop every press at once.</p></div>
    <h3>What happened</h3>${log.length ? html`<ul class="note">${log.map((l) => html`<li>${l}</li>`)}</ul>` : html`<p class="note">Nothing yet.</p>`}
  </section>`, rulesRoot);
}

// ---- map
const mapRoot = $("mapHost"), clock = createMapClock();
let mapIndex = null, mapNames = new Map(), mapErr = "", lastRead = "", lastSent = {}, lastTry = null;
let mapBusy = /** @type {{ t0: number, frac: number, label: string } | null} */ (null);
/** The map list (static game data): kept in the shared cache (versioned), read in idle time after the first paint and when the Map tab opens, with a percentage line while it reads. */
async function loadMaps() {
  if (mapIndex || mapBusy) return;
  mapErr = ""; mapBusy = { t0: Date.now(), frac: 0.1, label: "Reading the map list" }; renderMap(); const tick = setInterval(renderMap, 250);
  try {
    const rows = await cached("maple-watch:maps", () => fetch("/data/game/maps.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }), { version: "game-1", ttl: 24 * 3600e3 });
    if (mapBusy) { mapBusy.frac = 0.8; mapBusy.label = "Indexing " + rows.length + " maps"; }
    mapIndex = indexMaps(rows); mapNames = new Map(rows.map((m) => [m.id, m.name]));
  } catch (e) { mapErr = "Could not load the map list: " + /** @type {any} */ (e).message; }
  clearInterval(tick); mapBusy = null; renderMap();
}
/** The map reader hands over what the title said (null when it saw nothing); this corrects it and keeps the time. */
export function feedMapTitle(text) {
  if (!mapIndex) return;
  lastRead = text || ""; const m = text ? matchMap(text, mapIndex) : null; lastTry = text ? m : lastTry;
  clock.push(m ? m.id : null, Date.now()); renderMap();
}
// M11: the map comes from the minimap panel in the one shared capture (title letters checked against the minimap picture and the map list), about once per second.
const mapReader = createMapReader({ getFrame: () => fullFrame(), onChange: (m) => { if (!mapIndex) return; clock.push(m ? m.id : null, Date.now()); lastRead = m ? m.name : ""; renderMap(); } });
function renderMap() {
  const secs = Object.entries(clock.seconds()).sort((a, b) => b[1] - a[1]).slice(0, 10), cur = clock.current;
  draw(html`<section class="tile-surface" data-bento-def="1" data-closed aria-label="Map">
    <h2>Map</h2>
    <p class="note">The map's name is drawn by the game in the top-left of the minimap in the client's UI face, which is not in the game files, so it is read by letter shapes (tall, short, dropping, narrow, wide) and matched against the ${mapIndex?.length ?? "…"} game maps, which corrects it and keeps the time you spend on each map. The shape reader (formulas/map-title-reader.mjs) is built and tested on captures; feeding it from the shared screen is not wired yet, so the box below tests the correction.</p>
    <div class="mapnow">${cur != null ? mapNames.get(cur) : "No map yet"}</div>
    <label class="fld">Title as read (test) <input .value=${lastRead} placeholder="Henesys" @input=${(e) => feedMapTitle(/** @type {any} */ (e.target).value)}></label>
    ${lastRead && lastTry === null ? html`<p class="note">That does not match one map clearly: nothing is changed.</p>` : nothing}
    <div id="mapProg" class="ui-lazy-status" ?hidden=${!mapBusy}></div>${mapErr ? errorBanner({ message: mapErr, onRetry: loadMaps }) : nothing}
    ${secs.length ? html`<table class="note"><thead><tr><th>Map</th><th>Seconds</th></tr></thead><tbody>${secs.map(([id, s]) => html`<tr><td>${mapNames.get(+id) ?? id}</td><td>${s}</td></tr>`)}</tbody></table>` : html`<p class="note">Time per map shows here once a map was read twice in a row.</p>`}
  </section>`, mapRoot);
  const prog = $("mapProg"); if (prog && !mapBusy) draw(nothing, prog); else if (prog && mapBusy) drawProgress(prog, { status: "loading", fraction: mapBusy.frac, label: mapBusy.label, startedAt: mapBusy.t0, error: "" }, Date.now(), loadMaps);
}
// the seconds counted so far go to the hub once a minute (only what is new)
setInterval(() => {
  const now = clock.seconds(), maps = [];
  for (const [id, s] of Object.entries(now)) { const d = s - (lastSent[id] || 0); if (d > 0 && maps.length < 20) { maps.push({ id: +id, seconds: Math.min(3600, d) }); lastSent[id] = s; } }
  if (maps.length) fetch("/api/watch/map-time", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile: PROFILE_ID, maps }) }).catch(() => {});
}, 60_000);

renderRules(); renderMap();
pagePrefetch().add("maple-watch:maps", () => loadMaps());   // collapsed: read in browser idle time after the first paint
if (!["#preset", "#watch", "#sessions"].includes(location.hash)) loadMaps();

// ---- the one Overlay tab (auras, readout, HP/MP alerts, screen, session bar), the rest of the tabs
const hpmp = createHpMp({ profile: PROFILE_ID, onLog: note });
const monitor = startCaptureMonitor({ frames: () => brCore.frameCount, readMs: () => readCost().readMs });
onFps((f) => mapReader.setIntervalMs(periodMs(mapFps(f, getShed()))));   // the map follows the parse rate, up to 4 a second
onShed(() => mapReader.setIntervalMs(periodMs(mapFps(getFps(), getShed()))));
mountHotkeys($("hotkeysHost"), { profile: PROFILE_ID });
const sessions = mountSessions($("sessionsHost"), { profile: PROFILE_ID, currentMap: () => ({ id: clock.current, name: clock.current != null ? mapNames.get(clock.current) || "" : "" }) });
const overlayTab = mountOverlayTab($("overlayHost"), {
  profile: PROFILE_ID, sessions, hpmp, monitor, brCore, setBuffAlerts, readCost, lastRead: readRecords, buffReads,
  reading: () => lastReading,
  grab: () => { const c = fullFrame(); return c ? { source: c, w: c.width, h: c.height } : null; },
  shareState: () => !!fullFrame(), askShare: () => shareBus.ask.share(),
  mapRead: () => ({ name: mapReader.current?.name || (clock.current != null ? mapNames.get(clock.current) || "" : "") }),
  mapRecord: () => mapReader.lastRead(),
  setVitalsAreas, setMapHint: (r) => mapReader.setHint(r),
  mapLayout: () => mapReader.status.layout || "none",
  mapInfo: () => { const m = mapReader.current, name = m?.name || (clock.current != null ? mapNames.get(clock.current) || "" : ""); return { name, confidence: m ? m.confidence : null, state: !name ? "none" : m && m.confidence >= 0.9 ? "ok" : "warn" }; },
});
initTabs({ onShow: (id) => { if (id !== "preset") loadMaps(); if (["setup", "alerts", "vitals", "looks"].includes(id)) overlayTab.show(id); if (id === "sessions") { sessions.load(); for (const n of ["cSound", "hotkeysHost"]) { const e = $(n); e.hidden = false; $("sessionsHost").append(e); } } } });
settleLayout($("watch-grid"), { quietMs: 60 });   // T15: safety net only: reveals once the grid reported its first pack plus a short quiet time (the causes are reserved below)
// M5 mount point: the 1 fps still of the game window (frame-preview.mjs) sits above the area editors on Buffs, Vitals and Overlay.
// Area rectangles go in its `overlay` slot once the single shared reader config exists; until then it shows the picture only.
// T15: the preview host gets its final shown/hidden state now, in the same task as the tabs (it used to appear ~400 ms later and push every card down 92 px); its space is reserved in css
const FRAME_TABS = ["preset", "readers", "watch"];
const syncFrameHost = () => { $("frameHost").hidden = !FRAME_TABS.includes(location.hash.slice(1)); };
syncFrameHost(); addEventListener("hashchange", syncFrameHost); document.querySelector(".tabs")?.addEventListener("click", () => setTimeout(syncFrameHost, 0));
Promise.all([import("/hub/js/frame-preview.mjs"), import("/hub/js/br-core.mjs")]).then(([{ mountFramePreview }, core]) => {
  const host = $("frameHost"); const fp = mountFramePreview(host, { grab: () => (core.SRC() ? { source: core.SRC(), w: core.SW(), h: core.SH() } : null) });
  addEventListener("pagehide", () => fp.stop());
}).catch(() => { $("frameHost").hidden = true; });
