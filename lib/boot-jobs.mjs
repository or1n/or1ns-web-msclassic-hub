// G11: the heavy start-up passes (relink to cozy ids, link game ids) are idempotent but not free, and the tray restarts the hub on any file change.
// A job runs at start only when it is due: never run, the hub version changed, the last run is older than the gap, or MSC_BOOT_JOBS=force.
// The marker file (data/boot-jobs.json) holds { name: { at, version } }. A failed job leaves no marker, so it is tried again next start.
import { readFileSync, writeFileSync, renameSync } from "node:fs";

/** @param {string} file @returns {Record<string, { at: number, version: string }>} */
function read(file) { try { return JSON.parse(readFileSync(file, "utf8")) || {}; } catch { return {}; } }

/** @param {string} file @param {string} name @param {{ version: string, now?: number, gapMs?: number, force?: boolean }} o */
export function bootJobDue(file, name, { version, now = Date.now(), gapMs = 3600e3, force = process.env.MSC_BOOT_JOBS === "force" }) {
  if (force) return true;
  const m = read(file)[name];
  return !m || m.version !== version || !(now - m.at < gapMs);
}

/** @param {string} file @param {string} name @param {{ version: string, now?: number }} o */
export function bootJobDone(file, name, { version, now = Date.now() }) {
  const all = read(file); all[name] = { at: now, version };
  try { writeFileSync(file + ".tmp", JSON.stringify(all)); renameSync(file + ".tmp", file); } catch { /* the job just runs again next start */ }
}
