// A JSON file that holds something only the owner can give back (settings, device revocations, corrections): only a missing file is "empty".
// Anything else that cannot be read is kept aside and reported as bad, so the caller does not write over it.
import { readFileSync } from "node:fs";
import { keepCorrupt } from "../../../../shared/node/files.mjs";

/** @param {string} file @param {any} fallback @returns {{ data: any, bad: boolean }} */
export function readOwnerFile(file, fallback) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch (e) { return { data: structuredClone(fallback), bad: /** @type {any} */ (e)?.code !== "ENOENT" }; }
  try { const data = JSON.parse(text); if (data && typeof data === "object") return { data, bad: false }; } catch { /* not JSON */ }
  keepCorrupt(file);
  return { data: structuredClone(fallback), bad: true };
}
export const badFile = (file) => new Error(`${file.split(/[\\/]/).pop()} could not be read; it is left as it is (nothing was written)`);
