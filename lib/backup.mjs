// Backups of the hub database (B5). A snapshot is a full, consistent copy made with VACUUM INTO (safe while the hub runs).
// Automatic snapshots are named auto-<time>.db and the newest KEEP are kept; hand-made backups in the same folder are never touched.
// checkRestore() proves a snapshot can be used: it opens a copy and runs integrity_check, foreign_key_check and row counts.
import { Database } from "node:sqlite";
import { mkdirSync, readdirSync, statSync, rmSync, copyFileSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";

export const KEEP = 7;
const AUTO = /^auto-\d{8}-\d{6}\.db$/;
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** Auto snapshots in dir, newest first: [{ file, at }]. */
export function autoSnapshots(dir) {
  let names = [];
  try { names = readdirSync(dir).filter((n) => AUTO.test(n)); } catch { return []; }
  // the time is in the name, so sorting by name is newest-first even when file times were changed by a copy
  return names.sort().reverse().map((n) => ({ file: join(dir, n), at: statSync(join(dir, n)).mtimeMs }));
}

/** Writes a snapshot of db into dir and removes auto snapshots beyond KEEP. Returns the new file. */
export function snapshot(db, dir, { keep = KEEP, now = new Date() } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `auto-${stamp(now)}.db`);
  db.prepare("VACUUM INTO ?").run(file);
  for (const old of autoSnapshots(dir).slice(keep)) rmSync(old.file, { force: true });
  return file;
}

/** True when the newest auto snapshot is older than maxAgeMs (or there is none). */
export const snapshotDue = (dir, maxAgeMs = 24 * 3600e3) => { const s = autoSnapshots(dir)[0]; return !s || Date.now() - s.at > maxAgeMs; };

/** Restores a copy of file to a temporary place and checks it. Returns { ok, file, ms, integrity, foreignKeyProblems, rows }. */
export function checkRestore(file) {
  const t0 = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "restore-"));
  const copy = join(dir, "restored.db");
  try {
    copyFileSync(file, copy);
    const db = new Database(copy, { readOnly: true });
    try {
      const integrity = db.prepare("PRAGMA integrity_check").all().map((r) => Object.values(r)[0]).join("; ");
      const foreignKeyProblems = db.prepare("PRAGMA foreign_key_check").all().length;
      const rows = {};
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
        rows[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${String(name).replace(/"/g, "")}"`).get().n;
      }
      return { ok: integrity === "ok" && foreignKeyProblems === 0, file, ms: Math.round(performance.now() - t0), integrity, foreignKeyProblems, rows };
    } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** B5: restore-check a snapshot and record the result (data/logs/restore-check.json). Returns the result. */
export function recordRestoreCheck(snapshotFile, outFile, now = new Date()) {
  let r;
  try { r = checkRestore(snapshotFile); } catch (e) { r = { ok: false, file: snapshotFile, error: String(e?.message || e) }; }
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify({ ...r, at: now.toISOString() }, null, 2) + "\n");
  return r;
}

/** Age in days and result of the last recorded restore check; { ok: false } when there is none. */
export function restoreProof(outFile, now = Date.now()) {
  try { const j = JSON.parse(readFileSync(outFile, "utf8")); const days = (now - Date.parse(j.at)) / 86400e3; return { ok: j.ok === true && days <= 7, days: Math.round(days * 10) / 10, passed: j.ok === true }; }
  catch { return { ok: false, days: null, passed: false }; }
}
