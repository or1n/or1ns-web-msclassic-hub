// Parse rate of the readers (HP/MP/EXP, buffs, map): how often the shared game window is read, and what that costs.
// Setting: 0 = automatic (10 a second at least, up to 20 when the PC has headroom: shared/js/perf-governor.mjs), or a manual 10 to 30.
//   costShare(readMs, fps)   -> share of one CPU core the reading takes (0..1)
//   fitFps(want, readMs, maxShare) -> { fps, lowered }  the highest rate <= want whose cost stays within maxShare (never below the 10 floor)
//   effectiveFps(setting, governorFps) -> the rate the readers follow now
//   periodMs(fps), mapFps(fps, shed)
import { FPS_MIN, clampFps } from "./overlay-config.mjs";

/** Share of one core: milliseconds per read x reads a second / 1000. */
export function costShare(readMs, fps) {
  const ms = Number(readMs), f = Number(fps);
  return Number.isFinite(ms) && ms > 0 && Number.isFinite(f) && f > 0 ? (ms * f) / 1000 : 0;
}

/** The rate the page can really hold: lowers the wanted rate until the reading uses at most maxShare of a core; the 10 floor is kept (work is shed instead, see the governor). */
export function fitFps(want, readMs, maxShare = 0.5) {
  const w = Math.max(FPS_MIN, clampFps(want) || FPS_MIN); let f = w;
  while (f > FPS_MIN && costShare(readMs, f) > maxShare) f--;
  return { fps: f, lowered: f < w };
}

/** Setting 0 follows the governor's rate; a manual value is used as it is. */
export const effectiveFps = (setting, governorFps) => clampFps(setting) || Math.max(FPS_MIN, Math.round(Number(governorFps) || FPS_MIN));

/** The timer period for a rate (automatic counts as the 10 floor). */
export const periodMs = (fps) => Math.round(1000 / (clampFps(fps) || FPS_MIN));

/** The map name changes rarely and its read is dearer: up to 4 a second, fewer when the governor sheds work (level 1: 2, level 2: 1). */
export const MAP_MAX_FPS = 4;
export const mapFps = (fps, shed = 0) => Math.min([4, 2, 1][Math.max(0, Math.min(2, shed | 0))], Math.max(1, clampFps(fps) || FPS_MIN));
