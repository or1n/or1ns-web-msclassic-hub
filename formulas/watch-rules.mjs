// Maple Watch rules (W3). Decides, from the latest readings, which alerts to show and which keys the OWNER asked to be pressed.
// Pure. It never sends a key: it only returns { alerts, presses }. A press is returned only when keysEnabled (the stop switch) is on AND
// that rule's own press is on AND its cool-down is over. BWatcher (not this module) turns a press into a key stroke, only on the
// owner's own game window, and the whole thing is OFF until the owner switches it on.

/** The value a rule compares: a percent or the current number. */
export function measure(rule, reading) {
  if (!reading) return null;
  if (rule.mode === "value") return Number.isFinite(reading.cur) ? reading.cur : null;
  if (Number.isFinite(reading.pct)) return reading.pct;
  return reading.max > 0 && Number.isFinite(reading.cur) ? (reading.cur / reading.max) * 100 : null;
}

/** A new, empty memory for evaluate(): when each rule last fired and whether it is currently below. */
export const freshState = () => ({ below: {}, lastPress: {} });

/**
 * @param {{ keysEnabled: boolean, list: any[] }} rules  normalized rules
 * @param {Record<string, { cur?: number, max?: number, pct?: number } | null>} readings  by area: hp, mp, exp
 * @param {{ below: Record<string, boolean>, lastPress: Record<string, number> }} state  changed in place
 * @param {number} now  milliseconds
 */
export function evaluate(rules, readings, state, now) {
  const alerts = [], presses = [], cleared = [];
  for (const r of rules.list) {
    if (!r.on) { state.below[r.id] = false; continue; }
    const v = measure(r, readings[r.area]);
    if (v == null) continue;                         // nothing read: neither alert nor key (never act on a missing number)
    const low = v < r.below, was = !!state.below[r.id];
    state.below[r.id] = low;
    if (!low) { if (was) cleared.push({ id: r.id, area: r.area }); continue; }
    if (r.alert && !was) alerts.push({ id: r.id, area: r.area, value: v, below: r.below, mode: r.mode });
    if (rules.keysEnabled === true && r.press.enabled && r.press.key && now - (state.lastPress[r.id] ?? -Infinity) >= r.press.cooldownMs) {
      state.lastPress[r.id] = now; presses.push({ id: r.id, key: r.press.key, area: r.area });
    }
  }
  return { alerts, presses, cleared };
}
