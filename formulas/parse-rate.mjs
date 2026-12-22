// Parse rate of the readers (HP/MP/EXP, buffs, map): how often the shared game window is read, and what that costs.
//   costShare(readMs, fps)        -> share of one CPU core the reading takes (0..1)
//   fitFps(want, readMs, maxShare) -> { fps, lowered }  the highest rate <= want whose cost stays within maxShare (never below 1)
import { FPS_MIN, clampFps } from "./overlay-config.mjs";

/** Share of one core: milliseconds per read x reads a second / 1000. */
export function costShare(readMs, fps) {
  const ms = Number(readMs), f = Number(fps);
  return Number.isFinite(ms) && ms > 0 && Number.isFinite(f) && f > 0 ? (ms * f) / 1000 : 0;
}

/** The rate the page can really hold: lowers the wanted rate until the reading uses at most maxShare of a core. */
export function fitFps(want, readMs, maxShare = 0.5) {
  const w = clampFps(want); let f = w;
  while (f > FPS_MIN && costShare(readMs, f) > maxShare) f--;
  return { fps: f, lowered: f < w };
}

/** The timer period for a rate. */
export const periodMs = (fps) => Math.round(1000 / clampFps(fps));

/** The map reader does not need the fast rate (a map change is rare and its read is dearer): it follows the rate up to this many a second. */
export const MAP_MAX_FPS = 2;
export const mapFps = (fps) => Math.min(MAP_MAX_FPS, clampFps(fps));
