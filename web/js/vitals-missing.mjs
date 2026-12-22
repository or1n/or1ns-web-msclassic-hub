// Which of HP, MP and EXP has no place found yet, and how a later scan adds to the places already found. Pure.
export const RESCAN_MS = 5000;
const KEYS = ["hp", "mp", "exp"];
/** @param {Record<string, any> | null} boxes @returns {string[]} */
export const missingKeys = (boxes) => KEYS.filter((k) => !boxes?.[k]);
/** A new find replaces the old place; a part the scan did not find keeps the place it had. */
export function mergeBoxes(old, found) {
  const out = { ...(old || {}) };
  for (const k of KEYS) if (found?.[k]) out[k] = found[k];
  return out;
}
