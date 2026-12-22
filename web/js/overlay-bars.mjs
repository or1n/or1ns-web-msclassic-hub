// The two always-visible lines of the Overlay tab: the SESSION bar (state, time, EXP per hour, map, buttons) and the CAPTURE status line.
import { html, nothing } from "/shared/js/view.mjs";

/** @param {{ snap: any, map: { name: string, confidence: number | null, state: string }, profile: string, act: Record<string, () => void> }} o */
export function sessionBar({ snap, map, profile, act }) {
  const s = snap, st = !s.running ? "No session" : s.paused ? "Paused" : "Running";
  return html`<section class="ui-sessionbar" aria-label="Session and map">
    <span class="ui-sessionbar__stat"><b role="status"><span class="ui-sessionbar__dot" data-state=${!s.running ? "none" : s.paused ? "warn" : "ok"}></span>${st}</b><span>Session</span></span>
    <span class="ui-sessionbar__stat"><b>${s.running ? s.clock : "-"}</b><span>Session time</span></span>
    <span class="ui-sessionbar__stat"><b>${s.running ? s.perHour.toLocaleString() : "-"}</b><span>EXP per hour</span></span>
    <span class="ui-sessionbar__stat"><b>${s.running ? s.exp.toLocaleString() : "-"}</b><span>EXP gained</span></span>
    <span class="ui-sessionbar__stat" title="The map name is read from the minimap; shown here at once">
      <b><span class="ui-sessionbar__dot" data-state=${map.state}></span>${map.name || "Map not read yet"}</b><span>Map${map.confidence != null ? ` · ${Math.round(map.confidence * 100)} % sure` : ""}</span></span>
    <span class="ui-sessionbar__stat"><b>${profile}</b><span>Profile</span></span>
    <span class="row">
      <button class="btn btn--primary" type="button" ?disabled=${s.busy || s.running} @click=${act.start}>Start session</button>
      <button class="btn" type="button" ?disabled=${s.busy || !s.running} aria-pressed=${String(s.paused)} title="Stops the timer and EXP per hour while you are AFK" @click=${act.pause}>${s.paused ? "Resume timer" : "Pause timer"}</button>
      <button class="btn btn--danger" type="button" ?disabled=${s.busy || !s.running} title="Zeroes EXP per hour, time and drops of the running session" @click=${act.reset}>Reset session</button>
      <button class="btn" type="button" ?disabled=${s.busy || !s.running} @click=${act.stop}>Stop</button>
      <button class="btn" type="button" title="Past and running sessions, EXP and drops per map" @click=${act.history}>History</button></span>
    ${s.err ? html`<span class="err" role="alert">${s.err}</span>` : nothing}
  </section>`;
}

/**
 * Polling is the page asking for a picture (the parse rate); new frames are pictures Chrome actually delivered: a window capture only sends one when the
 * window changes. Tell them apart and warn when nothing new came for a while.
 * @param {{ mon: any, frames: () => number }} o
 */
export function createCaptureLine({ mon, frames }) {
  let last = frames(), lastNew = performance.now(), fps = 0, at = performance.now();
  return () => {
    const now = performance.now(), f = frames(), s = mon.status();
    if (f !== last) { fps = (f - last) / ((now - at) / 1000); lastNew = now; last = f; } else if (now - at > 1500) fps = 0;
    at = now;
    const quiet = (now - lastNew) / 1000, shared = Number.isFinite(s.capFps) || f > 0;
    return { line: mon.line(), polling: s.readFps, newFps: fps, quiet, warn: s.warn || (shared && quiet > 5 ? `No new picture for ${Math.round(quiet)} s: Chrome only sends one when the game window changes (a still or minimised game sends none). The readers keep their last result.` : "") };
  };
}
export function captureLine(c, ms, share) {
  return html`<p class="note" role="status" data-capture-status>Polling ${c.polling ?? "?"} a second · new pictures ${c.newFps.toFixed(1)} a second · ${c.line || "capture not started"}${ms != null ? ` · one read ${ms.toFixed(1)} ms${share != null ? ` (${(share * 100).toFixed(1)} % of one core)` : ""}` : ""}</p>
    ${c.warn ? html`<p class="note" role="alert">${c.warn}</p>` : nothing}`;
}
