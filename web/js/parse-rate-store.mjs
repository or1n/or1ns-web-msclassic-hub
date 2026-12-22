// The effective parse rate (frames a second, 1 to 10) the readers follow. DOM-free: the card (parse-rate-card.mjs) sets it, each reader subscribes and
// restarts its own timer. effective = what the page can really hold (it may be lower than the saved wish; see formulas/parse-rate.mjs fitFps).
import { clampFps } from "../../formulas/overlay-config.mjs";

let fps = clampFps(undefined);
const subs = new Set();
export const getFps = () => fps;
/** Set the rate; subscribers hear it only when it really changed. Returns the clamped value. */
export function setFps(v) {
  const next = clampFps(v);
  if (next !== fps) { fps = next; for (const fn of subs) { try { fn(fps); } catch { /* one reader's problem does not stop the others */ } } }
  return fps;
}
/** Be told now and on every change; returns the way to stop. */
export function onFps(fn) { subs.add(fn); try { fn(fps); } catch { /* ignore */ } return () => subs.delete(fn); }

// Whether buff alerts go to the overlay at all (the Buff alerts switch in the Vitals tab; /api/overlay parts.buffs.on). HP and MP alerts have their own switches.
let buffAlerts = true;
export const buffAlertsOn = () => buffAlerts;
export const setBuffAlerts = (on) => { buffAlerts = on !== false; };
