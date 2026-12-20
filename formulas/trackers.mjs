// The maths of the screen trackers that need no new picture reading (ROADMAP E4 4.3 to 4.5). Pure: the readers feed numbers, these return rates.
//   mesoRate(samples)         meso gained per hour; a big drop between two readings is "spent" and is not counted as a loss
//   stockUse(samples)         how many of an item are used per hour; a count that goes up (bought, picked up) restarts the series, it is never a negative use
//   cooldownLeft(...)         seconds left on a skill: from the digits when they were read, else from the quick-slot wipe frame (frame k of 0..15)

/** @typedef {{ t: number, v: number }} Sample  t in ms, v the value read */

/** Meso per hour from readings taken while the inventory was open. Gains add up; a drop of more than `spentAt` (default 5 %) of the current total is spending and is skipped. */
export function mesoRate(samples, { spentAt = 0.05 } = {}) {
  const s = samples.filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v)).sort((a, b) => a.t - b.t); if (s.length < 2) return null;
  let gained = 0, spent = 0;
  for (let i = 1; i < s.length; i++) { const d = s[i].v - s[i - 1].v; if (d > 0) gained += d; else if (d < 0 && -d > spentAt * s[i - 1].v) spent += -d; else gained += d; }
  const span = s[s.length - 1].t - s[0].t; if (span < 60_000) return null;
  return { perHour: Math.round((gained / span) * 3_600_000), gained, spent, spanMs: span };
}

/** Use per hour of a stack (potions). Decreases count as use; an increase means a refill, so the series starts again from that reading. */
export function stockUse(samples) {
  const s = samples.filter((x) => Number.isFinite(x.t) && Number.isFinite(x.v)).sort((a, b) => a.t - b.t); if (s.length < 2) return null;
  let used = 0, from = s[0].t, last = s[0];
  for (let i = 1; i < s.length; i++) { if (s[i].v > last.v) { from = s[i].t; used = 0; } else used += last.v - s[i].v; last = s[i]; }
  const span = last.t - from; if (span < 60_000) return null;
  const perHour = (used / span) * 3_600_000, left = last.v;
  return { perHour, used, left, hoursLeft: perHour > 0 ? left / perHour : null, spanMs: span };
}

/** Seconds left on a cooldown. `digits` is the number read from the cooldown font (exact when present); otherwise the wipe frame k (0 = full, 15 = nearly done) gives cool * (16 - k) / 16. */
export function cooldownLeft({ digits = null, frame = null, cool = null }) {
  if (Number.isFinite(digits) && digits >= 0) return { left: digits, source: "digits" };
  if (Number.isInteger(frame) && frame >= 0 && frame <= 15 && Number.isFinite(cool) && cool > 0) return { left: (cool * (16 - frame)) / 16, source: "wipe" };
  return null;
}
