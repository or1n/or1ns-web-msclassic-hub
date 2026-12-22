// v4 element animation (docs/OVERLAY-UX.md section 9): one pure function of time, shared with the reference (formulas/overlay-anim.mjs, frozen by
// overlay-anim-vectors.json; MWatch follows the same vectors). Start, main (loops) and finish slots; offsets are px from the icon height.
import { animAt } from "../../formulas/overlay-anim.mjs";
export { animAt };

/** True when the element needs frames at all (a main loop, or a start or finish slot): a static element is drawn once. */
export function isAnimated(fx) {
  const a = fx?.anim ?? {};
  return (a.main?.kind ?? "none") !== "none" || ((a.start?.kind ?? "none") !== "none" && (a.start?.ms ?? 0) > 0) || (a.finish?.kind ?? "none") !== "none";
}
/** Length of one main cycle in ms (preview loops and "play once" use it). */
export const cycleMs = (anim) => 1000 / Math.max(0.1, anim?.main?.speed ?? 1);
/** The state to draw at `age` ms (ms since the element appeared); finishAt = age when it started to leave, or null. */
export const animState = (el, age, finishAt, iconH) => animAt(el?.fx?.anim, age, finishAt ?? null, iconH);
/** Reduced motion: the element stands still (no main loop, no start or finish movement) but still ends when its finish is due. */
export const staticState = (finishAt, age) => ({ dx: 0, dy: 0, scale: 1, alpha: 1, done: finishAt != null && age >= finishAt });
