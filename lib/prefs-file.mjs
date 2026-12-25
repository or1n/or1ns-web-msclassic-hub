// Your settings (theme, header position, cursor, Sin Builder character, Scroll Lab state) as one JSON file in your own AppData,
// not in the shared database: %LOCALAPPDATA%\MSClassicSuite\hub-user\prefs.json. The Storage dialog can copy it to the server folder.
// First start: whatever the old database table held is copied in once.
import { writeFileSync, existsSync, renameSync } from "node:fs";
import { readOwnerFile, badFile } from "./owner-file.mjs";
import { join } from "node:path";
import { userDataDir } from "../../../../shared/node/userdir.mjs";

export const STORE = { suite: "MSClassicSuite", app: "hub-user", dir: userDataDir({ suite: "MSClassicSuite", app: "hub-user" }) };
const FILE = join(STORE.dir, "prefs.json");
let cache = null;
function read() {
  if (cache) return cache;
  const r = readOwnerFile(FILE, {});
  if (!r.bad) cache = r.data;   // a file that cannot be read is not cached and not written over
  return r.data;
}
function write() { const tmp = FILE + ".tmp"; writeFileSync(tmp, JSON.stringify(cache, null, 2) + "\n"); renameSync(tmp, FILE); }

/** Copy the old database prefs in, once (only when the file does not exist yet). */
export function migratePrefs(db) {
  if (existsSync(FILE)) return 0;
  cache = {}; let n = 0;
  try { for (const r of db.prepare("SELECT key, value, updated_at FROM prefs").all()) { cache[r.key] = { value: JSON.parse(r.value), updated_at: r.updated_at }; n++; } } catch { /* no table yet */ }
  write(); return n;
}
export function getPrefs(keys) { const c = read(), out = {}; for (const k of keys) if (c[k]) out[k] = c[k]; return out; }
export function setPref(key, value) { read(); if (!cache) throw badFile(FILE); cache[key] = { value, updated_at: new Date().toISOString() }; write(); }
/** One stored preference ({ value, updated_at }) or null. */
export function getPref(key) { return read()[key] || null; }
/** Stores a preference with a given time (a document written by an app keeps the time the app saved it). */
export function setPrefAt(key, value, updated_at) { read(); if (!cache) throw badFile(FILE); cache[key] = { value, updated_at }; write(); }
