// Maple Watch reader: pop-out, link, alerts and the buff list (split from buff-reader.mjs).
import "./br-digits.mjs";
import { html, nothing, draw, fresh } from "/shared/js/view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { adoptCss } from "/shared/js/css-sheet.mjs";
import { loadSkillBuild, skillBuildView, bindSkillBuild, fitLevels, buffSeconds } from "/shared/js/skill-build.mjs";
import { openSection } from "/shared/js/collapse.mjs";
import { workerUrl } from "/shared/js/worker-url.mjs";
import { $, COUNT_CHOICES, COUNT_DEFAULT, LABEL, REPEAT_KEY, SH, SOUNDS, SW, TICK, banner, endAlert, frameCount, frozenShown, nagFn, nags, play, playChosen, playTone, preset, save, state, stopNags, stops, stream, useProc } from "./br-core.mjs";
import { armBase, armPoll, armRecording, beginRecording, cfgOf, disarm, drawReview, postJson, rec, recTimer, review, set_rec, set_review, stopRecording } from "./br-record.mjs";
import { perf } from "./br-match2.mjs";
import { CDT, DIG, capImg, slotW, statusOf } from "./br-digits.mjs";
import { drawCands, durTable, fmtDur, realDur } from "./br-events.mjs";
import { set_lastSec, set_pos, set_upSince, set_was } from "./br-match.mjs";
import { buffAlertsOn } from "/hub/js/parse-rate-store.mjs";

// ---- Pop out: a small always-on-top window with every buff and its time (Document Picture-in-Picture) ----
// It is part of this page (same script, same capture), so it costs nothing extra; closing it changes nothing else.
let pip = null;
const PIP_CSS = `body{margin:0;font:600 13px/1.3 system-ui,"Segoe UI",sans-serif;background:#12161c;color:#e8edf3}
ul{list-style:none;margin:0;padding:6px}li{display:grid;grid-template-columns:24px 1fr auto;gap:8px;align-items:center;padding:4px 6px;border-radius:6px}
li+li{margin-top:2px}img{width:24px;height:24px;image-rendering:pixelated}b{font-variant-numeric:tabular-nums}
.on b{color:#5fd38d}.grey{opacity:.55}.gone{background:#7a2a2a;animation:f 1s steps(2) infinite}@keyframes f{50%{background:#a83a3a}}
p{margin:6px 10px;color:#9aa4b1;font-weight:400;font-size:11px}`;
async function popOut() {
  if (!("documentPictureInPicture" in window)) { banner("Pop out needs Chrome 116 or newer"); return; }
  if (pip) { pip.focus?.(); return; }
  pip = await documentPictureInPicture.requestWindow({ width: 260, height: Math.min(480, 40 + preset().buffs.length * 34) });
  adoptCss(PIP_CSS, pip.document, pip);
  pip.document.title = "Buffs";
  pip.document.body.addEventListener("click", stopNags);   // a click on it stops the recast sound, like the banner
  pip.addEventListener("pagehide", () => { pip = null; });
  renderPip();
}
/** A buff picture: a recorded crop is a data address (shown as is); any other address goes through the shared itemIcon(). */
const buffPic = (src, size) => (!src ? html`<span></span>` : String(src).startsWith("data:image/") ? html`<img src=${src} alt="">` : itemIcon({ icon: src }, { size }));
export function renderPip() {
  if (!pip) return;
  const p = preset();
  draw(html`<ul>${p.buffs.map((b, i) => b.off ? nothing : html`<li class=${statusOf[i]?.cls || "grey"}>${buffPic(b.icon, 24)}<span>${b.name}</span><b>${statusOf[i]?.text || ""}</b></li>`)}</ul>${stream ? nothing : html`<p>Not watching: share the window in Maple Watch.</p>`}`, pip.document.body);
}
$("popout").addEventListener("click", popOut);

// ---- speed, once a second: what the capture delivers and what the watching costs ----
function showPerf() {
  const el = $("perf"); if (!el) return;
  if (!stream) { draw(nothing, el); return; }
  const now = performance.now(), secs = (now - perf.at) / 1000, fps = (frameCount - perf.frames0) / secs, full = perf.looks - perf.skipped;
  const all = {}; for (const L of Object.values(DIG)) { for (const v of Object.keys(L.min || {})) all["m" + v] = 1; for (const v of Object.keys(L.sec || {})) all["s" + v] = 1; }
  const d = DIG["*@" + (slotW() || 0)] || {}, miss = []; for (let v = 5; v <= 59; v++) if (!all["s" + v]) miss.push(v);
  const mins = Object.keys(all).filter((k) => k[0] === "m").map((k) => k.slice(1)).sort().join(", ") || "none";
  const row = (label, ...vals) => html`<div class="perf-row"><b>${label}</b><span>${vals.filter(Boolean).map((v, i) => html`${i ? html`<i> · </i>` : nothing}<span class="perf-v">${v}</span>`)}</span></div>`;
  draw(html`
    ${row("Capture", `${SW()}×${SH()}`, useProc ? `${fps.toFixed(1)} frames a second` : "read from the video (this browser cannot read the capture directly)", frozenShown ? "NO NEW PICTURE: not judging" : "")}
    ${row("Looks", `${(perf.looks / secs).toFixed(1)} a second`, `${perf.looks ? Math.round(perf.skipped / perf.looks * 100) : 0}% skipped (nothing changed)`, `${full ? (perf.ms / full).toFixed(1) : "0"} ms a look`)}
    ${row("Learning", `${perf.learned || 0} sure matches`, `${perf.cycles || 0} buff cycles recorded from the game`, perf.dropped ? `${perf.dropped} dropped (screen change or wrong length)` : "")}
    ${row("Digits here", `${Object.keys(d.min || {}).length} minute, ${Object.keys(d.sec || {}).length} second learned on this PC`)}
    ${row("All sizes", `minutes ${mins}`, `seconds still to see: ${miss.length ? miss.join(", ") : "none, full set"}`)}
    ${row("Game digits", CDT ? "seconds 5 to 59, minutes 1 to 9 (from the game files)" : "loading")}
    ${row("Guards", `${perf.dark || 0} dark looks (map change)`, `${perf.rejected || 0} icon checks that disagreed`, `${perf.fadeHeld || 0} faded copies held`)}`, el);
  Object.assign(perf, { looks: 0, skipped: 0, ms: 0, frames0: frameCount, at: now });
}

// ---- live link with the MWatch window (through the hub): state goes out on every change, commands come in ----
let pushPending = false, lastCmd = null;
const TAB_ID = Math.random().toString(36).slice(2);   // this tab, so the hub can tell two open Maple Watch tabs apart
export function pushState() {
  if (pushPending) return; pushPending = true;
  setTimeout(() => {
    pushPending = false;
    const p = preset();
    const state = {
      tab: TAB_ID, preset: p.name, sharing: !!stream, count: $("count")?.textContent || "",
      buffs: p.buffs.map((b, i) => ({ i, name: b.name, hotkey: cfgOf(b).key, icon: b.icon && !String(b.icon).startsWith("data:") ? b.icon : "", learned: !!b.ref, duration: realDur(b), cls: statusOf[i]?.cls || "grey", status: statusOf[i]?.text || (b.ref ? "waiting" : "learn it first") })),
      rec: rec ? { i: rec.i, name: p.buffs[rec.i]?.name, armed: !!rec.armed, secs: rec.t0 ? Math.round((Date.now() - rec.t0) / 1000) : 0, frames: rec.frames.length, session: rec.session || "" } : null,
      review: review ? { name: p.buffs[review.i]?.name, frames: review.frames.length, kept: review.frames.filter((f) => f.keep && !f.deleted).length, session: review.session || "" } : null,
      cfg: (() => { const c = rec ? rec.cfg : cfgOf(p.buffs[0]); return { key: c.key, secs: c.secs, every: c.every, autoStop: false }; })(),
    };
    postJson("/api/mwatch/state", state);
  }, 60);
}
// Chrome slows timers in background tabs to about once a minute, which stalled watching and the MWatch heartbeat.
// A worker's timer is not slowed, so it drives both.
export const bgTimer = (() => {
  let w;
  try { w = new Worker(workerUrl("/hub/tick-worker.js")); }
  catch (e) {
    // no worker (blocked or unsupported): fall back to plain timers so the rest of the page still starts
    console.error("Background timer worker not started:", e);
    const t = {};
    return { every(fn, ms) { const id = setInterval(fn, ms); t[id] = 1; return id; }, stop(id) { clearInterval(id); delete t[id]; } };
  }
  const fns = {}; let n = 0; w.onmessage = (e) => fns[e.data]?.();
  return { every(fn, ms) { const id = ++n; fns[id] = fn; w.postMessage({ id, ms }); return id; }, stop(id) { if (id) { w.postMessage({ id, stop: true }); delete fns[id]; } } };
})();
bgTimer.every(pushState, 1000);
bgTimer.every(showPerf, 1000);   // heartbeat, so MWatch knows the page is open
// Is MWatch connected to the hub? Then hide "Open MWatch" and say so; the check and its last answer go to the console for troubleshooting.
const bwSeen = { ok: null, at: 0, err: "" };
async function checkMWatch() {
  try { const j = await (await fetch("/api/mwatch/state", { cache: "no-store" })).json(); bwSeen.ok = (j.apps || 0) > 0; bwSeen.err = ""; }
  catch (e) { bwSeen.ok = null; bwSeen.err = String(e?.message || e); }
  bwSeen.at = Date.now(); /** @type {any} */ (window).__bwatcher = bwSeen;
  const el = $("bwStat"), btn = $("bwOpen"); if (!el) return;
  el.textContent = bwSeen.ok ? "MWatch: connected" : bwSeen.ok === false ? "MWatch: not running" : "MWatch: hub not reachable (" + bwSeen.err + ")";
  el.className = "note " + (bwSeen.ok ? "on" : "gone");
  if (btn) btn.hidden = !!bwSeen.ok;
}
bgTimer.every(checkMWatch, 5000); checkMWatch();
// commands and start-key presses arrive at once over Server-Sent Events (the browser reconnects by itself)
const events = new EventSource("/api/mwatch/events?for=page");
events.addEventListener("command", (e) => runCommand(JSON.parse(e.data)));
events.addEventListener("press", (e) => { const p = JSON.parse(e.data); if (rec?.armed && p.id > armBase) beginRecording(); });
events.addEventListener("open", pushState);
function runCommand(c) {
  try {
    if (c.id === lastCmd) return; lastCmd = c.id;
    if (c.cmd === "stop" || c.cmd === "cancel") { stopRecording(); return; }
    if (c.cmd === "test") { recast("Test", -1); endAlert(-1); return; }
    if (c.cmd === "record" && c.i != null) {
      const b = preset().buffs[c.i];
      if (!b) return;
      if (!stream) { banner("Share the MapleStory window first"); return; }
      if (rec) { banner("Already recording"); return; }
      set_review(null); drawReview(); armRecording(c.i); drawBuffs();
    }
  } catch (err) { console.warn(err); }
}

// ---- countdown: one tick and one line on screen per second, from the trigger point down to 1 ----
export function countdownStep(b, secs) {
  const c = cfgOf(b);
  if (c.sound) play(TICK);
  if (c.visual) postAlert(`${b.name} ${secs}`, b.name, b.full || b.icon || "", c.key);
}
// ---- recast: sound that repeats until the icon is back, banner, speech, overlay alert ----
// The sound repeats every "repeat" ms; the voice is said fully, then waits its own pause; the overlay stays on the game
// until the buff is up again. The buff's stop time ends all three.
export const voices = {};
function sayThen(text, c, done) {
  if (!("speechSynthesis" in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.pitch = c.pitch; u.rate = c.rate; const v = speechSynthesis.getVoices().find((x) => x.name === c.voiceName); if (v) u.voice = v; u.onend = done; u.onerror = done; speechSynthesis.speak(u); } catch {}
}
export function recast(name, i) {
  const text = `Recast ${name}`, b = preset().buffs[i], c = cfgOf(b);
  endAlert(i);
  const fire = () => { if (c.sound) playTone(c.tone); };
  nagFn[i] = fire; fire(); nags[i] = setInterval(fire, repeatMs);
  if (c.voice) { const loop = () => { if (!(i in nags)) return; voices[i] = setTimeout(() => { if (i in nags) sayThen(text, c, loop); }, voiceMs); }; voices[i] = 0; sayThen(text, c, loop); }
  if (c.visual) postAlert(text, name, b?.icon ? "/api/icon?src=" + encodeURIComponent(b.icon) : b?.full || "", c.key, true);   // the buff's own base picture, not a recorded frame
  if (c.stop > 0) stops[i] = setTimeout(() => endAlert(i), c.stop * 1000);
}
// The hub passes the alert to MWatch, with the buff's name, picture and hotkey for {buff}, {icon} and {key}. A failed post only means no overlay this time.
async function postAlert(text, buff = "", icon = "", key = "", hold = false) {
  if (!buffAlertsOn()) return;   // the Buff alerts switch of the Vitals tab is off
  try { await fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, buff, icon: icon && !icon.startsWith("data:") ? new URL(icon, location.href).href : icon, key, hold }) }); } catch {}
}
// the buff is up again (or its stop time came): the overlay goes away
export function clearAlert(buff) { fetch("/api/overlay/alert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clear: true, buff }) }).catch(() => {}); }
let voiceMs = 1500;
try { voiceMs = Number(localStorage.getItem("msc.mwatch.voiceMs")) || 1500; } catch {}
$("voiceMs").value = voiceMs;
$("voiceMs").addEventListener("change", (e) => { voiceMs = Math.max(0, Number(/** @type {any} */ (e.target).value) || 0); try { localStorage.setItem("msc.mwatch.voiceMs", String(voiceMs)); } catch {} });

// ---- repeat delay: slider and millisecond box, kept in this browser ----
let repeatMs = 2500;
function setRepeat(ms) {
  const v = Math.min(10000, Math.max(250, Math.round((Number(ms) || 2500) / 50) * 50));
  repeatMs = v;
  $("rangeMs").value = v; $("repeatMs").value = v; $("repeatOut").textContent = (v / 1000).toFixed(2) + " s";
  try { localStorage.setItem(REPEAT_KEY, String(v)); } catch {}
  for (const k of Object.keys(nags)) { clearInterval(nags[k]); nags[k] = setInterval(nagFn[k] || playChosen, repeatMs); }
}
try { setRepeat(localStorage.getItem(REPEAT_KEY) || 2500); } catch { setRepeat(2500); }
$("rangeMs").addEventListener("input", (e) => setRepeat(/** @type {any} */ (e.target).value));
$("repeatMs").addEventListener("change", (e) => setRepeat(/** @type {any} */ (e.target).value));

// ---- the buff list of the active preset ----
export const openSet = new Set();   // buffs whose settings row is open
const TONES = () => [["none", "No sound"], ...Object.keys(SOUNDS).map((k) => [k, LABEL[k]])];
function voiceOptions(sel) {
  const vs = "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
  return html`<option value="">System voice</option>${vs.map((v) => html`<option value=${v.name} ?selected=${v.name === sel}>${v.name}</option>`)}`;
}
// The build's skill for a buff, and whether the job line has it and the level reaches its job (SP > 0).
const skbSkill = (b) => SKB?.jobs.flatMap((j) => j.skills).find((x) => x.name === b.name) || null;
function unusable(b) {
  if (!SKB || b.src === "item" || !(b.durKey || durTable(b))) return "";
  const s = skbSkill(b); if (!s) return `${preset().job} does not have ${b.name}`;
  const sp = SKB.jobs.find((j) => j.job === s.job)?.sp; return sp === 0 ? `Level ${preset().level || "?"} has not reached ${s.job} yet` : "";
}
// The level: from the skill build when it sets it; a button to set it there when it does not; otherwise the old choice.
function lvlPart(b, i) {
  const t = durTable(b); if (!t) return nothing;
  const why = unusable(b); if (why) return html`<small class="muted">${why}</small>`;
  const s = SKB && skbSkill(b);
  if (s) { const lv = Number(preset().skills?.[s.name]) || 0; return lv ? html`<small class="muted" title="Set in the skill build above">Lv ${lv} (skill build)</small>` : html`<button type="button" class="btn btn--sm" data-setsk=${s.name} title=${"This character has no level in " + s.name + " yet"}>Set it for the character</button>`; }
  return html`<label class="lvl" title="Your skill level sets how long it lasts">Lv <select data-lvl=${i}>${t.map((d, k) => html`<option value=${k + 1} ?selected=${Number(b.lvl) === k + 1}>${k + 1} · ${fmtDur(d)}</option>`)}</select></label>`;
}
$("slots").addEventListener("click", (e) => {
  const b = /** @type {any} */ (e.target).closest?.("[data-setsk]"); if (!b) return;
  openSection($("cPreset")); openSection($("pskWrap"));
  const card = [...document.querySelectorAll("#pskills .skill-card")].find((c) => /** @type {any} */ (c).dataset.skill === b.dataset.setsk);
  if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("is-flash"); card.querySelector("input")?.focus(); setTimeout(() => card.classList.remove("is-flash"), 2000); }
});
export function drawBuffs() {
  pushState();
  const buffs = preset().buffs;
  const st = (b, i) => statusOf[i] || { cls: "grey", text: b.off ? "off" : b.ref ? "waiting" : "learn it first" };
  const tg = (i, k, on, label, tip) => html`<button type="button" class="tg" data-tg=${k} data-i=${i} aria-pressed=${String(on)} title=${tip}>${label}</button>`;
  const ico = { target: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>`, film: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>`, stop: html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>`, folder: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`, trash: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`, gear: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>` };
  const card = (b, i) => { const c = cfgOf(b), s1 = st(b, i), pic = b.full || b.icon, why = unusable(b); return html`<div class=${"bcard" + (b.off ? " is-off" : "")}>
      <div class=${"bhead" + (why ? " is-unusable" : "")} title=${why || ""}>
        <label class="sw" title="Off: not checked and no alerts"><input type="checkbox" role="switch" data-on=${i} ?checked=${!b.off} aria-label=${"Watch " + b.name}><span></span></label>
        ${buffPic(pic, 32)}
        <div><b title=${b.name}>${b.name}</b><small>${c.key ? html`${capImg(c.key)} · ` : "no hotkey · "}${b.duration ? fmtDur(b.duration) : "not recorded"}${b.known ? " (fixed)" : ""}</small>${lvlPart(b, i)}</div>
        <span class=${"status " + s1.cls} data-status=${i} title=${s1.text}>${s1.text}</span>
      </div>
      <div class="bmid">
        <div class="tgs">${tg(i, "soundOn", c.sound, "Sound", "Play the sound when the buff is gone")}${tg(i, "voiceOn", c.voice, "Voice", "Say it out loud")}${tg(i, "visualOn", c.visual, "Overlay", "Show the alert over the game (MWatch)")}</div>
        <div class="al2"><label title="Countdown before it runs out">Count <select data-count=${i}>${COUNT_CHOICES.map((v) => html`<option value=${v} ?selected=${Number(b.countAt ?? COUNT_DEFAULT) === v}>${v ? v + " s" : "off"}</option>`)}</select></label>
        <label title="The alert stops after this long (off: until the buff is back)">Stop <select data-f="alertStop" data-i=${i}>${[0, 10, 20, 30, 60, 120, 300].map((v) => html`<option value=${v} ?selected=${c.stop === v}>${v ? v + " s" : "never"}</option>`)}</select></label></div>
      </div>
      <div class="acts">
        <button type="button" class=${"iconbtn" + (rec?.i === i ? " primary" : "")} data-rec=${i} title=${rec?.i === i ? (rec.armed ? "Cancel" : "Stop recording") : "Record"} aria-label="Record">${rec?.i === i ? ico.stop : ico.film}</button>
        <button type="button" data-cast=${i} title="Cast this buff in the game, press this, then click its icon in the watched area">Casted</button>
        <button type="button" class="iconbtn" data-test=${i} title="Test icon: find it now, check its frames and what time each one means" aria-label="Test icon">${ico.target}</button>
        <button type="button" class="iconbtn" data-set=${i} aria-expanded=${String(openSet.has(i))} title="Hotkey, sound and voice" aria-label="Settings">${ico.gear}</button>
        <button type="button" class="iconbtn" data-folder=${i} title="Open the recording folder" aria-label="Open folder">${ico.folder}</button>
        <button type="button" class="iconbtn danger" data-del=${i} title=${"Remove " + b.name} aria-label=${"Remove " + b.name}>${ico.trash}</button>
      </div>${openSet.has(i) ? html`<div class="bset">
        <label>Hotkey <input data-hk=${i} readonly value=${c.key === " " ? "Space" : c.key || ""} placeholder="click, press key" title="Click, then press the key you cast it with. Backspace or Esc clears it."></label>
        <label>Sound <select data-f="sound" data-i=${i}>${TONES().map(([k, l]) => html`<option value=${k} ?selected=${c.tone === k}>${l}</option>`)}</select></label>
        <label>Voice <select data-f="voiceName" data-i=${i}>${voiceOptions(c.voiceName)}</select></label>
        <label>Pitch <input type="range" data-f="pitch" data-i=${i} min="0.5" max="2" step="0.1" value=${c.pitch}></label>
        <label>Speed <input type="range" data-f="rate" data-i=${i} min="0.5" max="2" step="0.1" value=${c.rate}></label>
        <button type="button" data-try=${i}>Test alert</button>
      </div>` : nothing}</div>`; };
  fresh(buffs.length ? html`<div class="bgrid">${buffs.map(card)}</div>` : html`<p class="note">No buffs yet. Open "Add buffs" below.</p>`, $("slots"));
}
function drawPresets() {
  fresh(state.presets.map((p) => html`<option value=${p.id} ?selected=${p.id === state.active}>${p.name}</option>`), $("preset"));
  const p = preset();
  $("pname").value = p.name; $("plevel").value = p.level ?? ""; $("pjob").value = p.job ?? ""; queueMicrotask(drawSkills);
  $("pdel").disabled = state.presets.length < 2;
}
export function drawAll() { drawPresets(); drawBuffs(); drawCands(); }
export function resetWatch() { set_was({}); set_lastSec({}); set_upSince({}); set_pos({}); clearInterval(recTimer); if (armPoll) disarm(); set_rec(null); stopNags(); $("count").textContent = ""; }

$("preset").addEventListener("change", (e) => { state.active = /** @type {any} */ (e.target).value; resetWatch(); save(); drawAll(); });
$("pnew").addEventListener("click", () => {
  const p = { id: "p" + Date.now(), name: "Preset " + (state.presets.length + 1), level: "", job: "", buffs: [] };
  state.presets.push(p); state.active = p.id; resetWatch(); save(); drawAll(); $("pname").focus();
});
$("pdel").addEventListener("click", () => {
  if (state.presets.length < 2) return;
  state.presets = state.presets.filter((p) => p.id !== state.active); state.active = state.presets[0].id; resetWatch(); save(); drawAll();
});
$("pname").addEventListener("change", (e) => { preset().name = /** @type {any} */ (e.target).value.trim() || preset().name; save(); drawPresets(); });
$("plevel").addEventListener("change", (e) => { preset().level = /** @type {any} */ (e.target).value; save(); drawSkills(); });
$("pjob").addEventListener("change", (e) => { preset().job = /** @type {any} */ (e.target).value; save(); $("pjobf").dataset.kind = ""; drawSkills(); });
const ALL_JOBS = await fetch("/api/job-names").then((r) => r.json()).then((j) => j.jobs).catch(() => []);   // the hub's list (parked 3rd jobs left out)
fresh(html`<option value="">Pick the job…</option>${ALL_JOBS.map((j) => html`<option>${j}</option>`)}`, $("pjob"));
// The character's skills: the same table as the Sin Builder (shared/js/skill-build.mjs, hub /api/skill-build).
export let SKB = null, skbBound = null;
export async function drawSkills() {
  const p = preset(), host = $("pskills");
  if (!p.job) { SKB = null; fresh(html`<p class="note">Pick the job and level to set the skills; then only its buffs are offered, with their length at your level.</p>`, host); $("pskNote").textContent = ""; drawCands(); return; }
  try { SKB = await loadSkillBuild(p.job, p.level || 1); } catch (e) { fresh(html`<p class="note">The skills did not load from the hub (${e.message}).</p>`, host); return; }
  p.skills = fitLevels(SKB, p.skills || {});
  fresh(skillBuildView(SKB, p.skills, { only: (s) => true }), host);
  $("pskNote").textContent = SKB.line.join(" → ") + (p.level ? ` · level ${p.level}` : "");
  if (skbBound !== host) { skbBound = host; bindSkillBuild(host, { get jobs() { return SKB.jobs; } }, () => preset().skills, (lv) => { preset().skills = lv; syncBuffLevels(); save(); drawSkills(); }); }
  syncBuffLevels(); drawCands();
}
// a skill buff in the preset takes its level, and so its length, from the skill build
function syncBuffLevels() {
  if (!SKB) return; const p = preset(); let ch = false;
  for (const b of p.buffs) { const s = SKB.jobs.flatMap((j) => j.skills).find((x) => x.name === b.name && x.durations); if (!s) continue; const lv = Number(p.skills?.[s.name]) || 0; if (lv && b.lvl !== lv) { b.durKey = b.durKey || s.durKey; b.lvl = lv; b.duration = buffSeconds(s, lv); b.liveDur = b.duration; ch = true; } }
  if (ch) { save(); drawBuffs(); }
}
