// One decision core for every Maple Watch reader: a buff icon, the HP bar and the MP bar all end in the same two questions, "how well does this look
// match" and "is the alert on". Pure: no DOM, no storage, no clock. The icon matching itself stays in buff-icons.mjs (isThisBuff / matchIcon); this
// file only turns its error into a score and holds the on/off state, so a buff that is cast again and a bar that rises above its threshold clear the
// alert by the very same step.
export { isThisBuff, matchIcon, identifyTracked } from "./buff-icons.mjs";

/** Mean colour difference (0 = identical) -> match score 0..1 (1 = identical). maxErr is the "does not fit at all" error, as in isThisBuff. */
export const matchScore = (err, maxErr = 80) => (Number.isFinite(err) ? Math.max(0, Math.min(1, 1 - err / maxErr)) : 0);

/** A bar reading as a percent of its maximum (0..100), or null when the numbers are not usable. */
export const pctOf = (value, max) => (Number.isFinite(value) && Number.isFinite(max) && max > 0 && value >= 0 ? Math.min(100, (value / max) * 100) : null);

/** Is a reading below the rule? mode "pct" compares a percent, mode "value" the raw number. */
export const isBelow = (reading, below) => Number.isFinite(reading) && Number.isFinite(below) && reading < below;

/** @type {Readonly<{ on: boolean, since: number | null }>} */
export const IDLE = Object.freeze({ on: false, since: null });

/**
 * One step of an alert. low = the reading is under the threshold (for a buff: the buff is not on screen). hysteresis (in the reading's own unit,
 * default 0) only delays the turn-ON side: the alert turns on at reading < below - hysteresis, so noise around the line does not flicker it. It turns
 * OFF at once: as soon as the reading is at or above the threshold (or the buff is back) the alert is cleared, like a re-cast buff.
 * Returns { state, changed, event } with event "on", "off" or null.
 * @param {{ on: boolean, since: number | null }} state
 * @param {{ reading: number | null, below: number, hysteresis?: number, now?: number }} input reading null = unreadable: the state is kept
 */
export function stepThreshold(state, { reading, below, hysteresis = 0, now = 0 }) {
  if (reading === null || reading === undefined || !Number.isFinite(reading)) return { state, changed: false, event: null };
  if (state.on) {
    if (reading >= below) return { state: { on: false, since: null }, changed: true, event: "off" };
    return { state, changed: false, event: null };
  }
  if (reading < below - Math.max(0, hysteresis)) return { state: { on: true, since: now }, changed: true, event: "on" };
  return { state, changed: false, event: null };
}

/**
 * The buff form of the same step: present = the icon is on screen (confirmed by isThisBuff). Gone -> alert on; back (re-cast) -> alert off at once.
 * Built on stepThreshold with reading 1 (present) or 0 (gone) against a threshold of 1, so there is one rule, not two.
 */
export const stepBuff = (state, present, now = 0) => stepThreshold(state, { reading: present ? 1 : 0, below: 1, now });
