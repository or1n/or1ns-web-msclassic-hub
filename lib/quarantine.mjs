// A body that failed its shape check is kept in data/quarantine (never in the database) so it can be looked at: what path, what was wrong, the body cut to 256 KB.
// The newest 200 are kept.
import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

/** @param {string} dir @param {{ path: string, error: string, body: unknown, from?: string }} o @returns {string} the file written */
export function quarantine(dir, { path, error, body, from = "" }) {
  mkdirSync(dir, { recursive: true });
  const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${String(path).replace(/[^\w]+/g, "_").slice(0, 60)}.json`;
  let text; try { text = JSON.stringify(body); } catch { text = String(body); }
  writeFileSync(join(dir, name), JSON.stringify({ path, error, from, at: new Date().toISOString(), size: text?.length ?? 0, body_head: String(text ?? "").slice(0, 256 * 1024) }));
  try { const all = readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); for (const f of all.slice(0, Math.max(0, all.length - 200))) unlinkSync(join(dir, f)); } catch { /* the next one trims */ }
  return name;
}
