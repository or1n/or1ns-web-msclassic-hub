// The effective parse rate (frames a second, 10 to 30; automatic runs 10 to 20 by shared/js/perf-governor.mjs) the readers follow. DOM-free: the card (parse-rate-card.mjs) sets it, each reader subscribes and
// restarts its own timer. effective = what the page can really hold (it may be lower than the saved wish; see formulas/parse-rate.mjs fitFps).
import { FPS_MIN, FPS_MAX } from "../../formulas/overlay-config.mjs";

const clampEff = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(FPS_MAX, Math.max(FPS_MIN, n)) : FPS_MIN; };
let fps = FPS_MIN;
const subs = new Set();
export const getFps = () => fps;
/** Set the rate; subscribers hear it only when it really changed. Returns the clamped value. */
export function setFps(v) {
  const next = clampEff(v);
  if (next !== fps) { fps = next; for (const fn of subs) { try { fn(fps); } catch { /* one reader's problem does not stop the others */ } } }
  return fps;
}
/** Be told now and on every change; returns the way to stop. */
export function onFps(fn) { subs.add(fn); try { fn(fps); } catch { /* ignore */ } return () => subs.delete(fn); }

// How much optional work the governor skips at the 10 floor (0 none, 1 map less often, 2 map rarely and vitals every 2nd frame).
let shed = 0; const shedSubs = new Set();
export const getShed = () => shed;
export function setShed(v) { const n = Math.max(0, Math.min(2, Math.floor(Number(v)) || 0)); if (n !== shed) { shed = n; for (const fn of shedSubs) { try { fn(n); } catch { /* ignore */ } } } return shed; }
export function onShed(fn) { shedSubs.add(fn); try { fn(shed); } catch { /* ignore */ } return () => shedSubs.delete(fn); }

// Whether buff alerts go to the overlay at all (the Buff alerts switch in the Vitals tab; /api/overlay parts.buffs.on). HP and MP alerts have their own switches.
let buffAlerts = true;
export const buffAlertsOn = () => buffAlerts;
export const setBuffAlerts = (on) => { buffAlerts = on !== false; };
