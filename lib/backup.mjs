// Backups of the hub database (B5). A snapshot is a full, consistent copy made with VACUUM INTO (safe while the hub runs).
// Automatic snapshots are named auto-<time>.db and the newest KEEP are kept; hand-made backups in the same folder are never touched.
// checkRestore() proves a snapshot can be used: it opens a copy and runs integrity_check, foreign_key_check and row counts.
import { Database } from "node:sqlite";
import { tbl } from "./sql-ident.mjs";
import { mkdirSync, readdirSync, statSync, rmSync, copyFileSync, mkdtempSync, writeFileSync, readFileSync, renameSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";

/** Retention policy: the newest KEEP automatic snapshots, plus the migration backups of the newest KEEP_MIGRATIONS migrations. */
export const KEEP = 3;
export const KEEP_MIGRATIONS = 3;
const AUTO = /^auto-\d{8}-\d{6}\.db$/;
/** before-<migration name>-<time>.db, written by openDb before a migration that touches rows. */
const MIGRATION = /^before-(m\d+[A-Za-z0-9-]*)-(\d{8}-\d{6})\.db$/;
export const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** Auto snapshots in dir, newest first: [{ file, at }]. */
export function autoSnapshots(dir) {
  let names = [];
  try { names = readdirSync(dir).filter((n) => AUTO.test(n)); } catch { return []; }
  // the time is in the name, so sorting by name is newest-first even when file times were changed by a copy
  return names.sort().reverse().map((n) => ({ file: join(dir, n), at: statSync(join(dir, n)).mtimeMs }));
}

/** Migration backups in dir: [{ file, migration, time }], newest migration first (by the number in its name, then by time). */
export function migrationBackups(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) { const m = MIGRATION.exec(n); if (m) out.push({ file: join(dir, n), migration: m[1], time: m[2] }); }
  const num = (x) => Number(/^m(\d+)/.exec(x.migration)[1]);
  return out.sort((a, b) => num(b) - num(a) || b.migration.localeCompare(a.migration) || b.time.localeCompare(a.time));
}

/** Dry run of the retention policy: which backup files would be kept and which removed. Only files matching the auto- and
 *  before-m<NN>- name patterns are ever listed; the live database, hand-made backups and sub folders are never touched. */
export function planRetention(dir, { keep = KEEP, keepMigrations = KEEP_MIGRATIONS } = {}) {
  const auto = autoSnapshots(dir).map((s) => s.file);
  const mig = migrationBackups(dir);
  const keepNames = new Set(mig.map((m) => m.migration).filter((v, i, a) => a.indexOf(v) === i).slice(0, keepMigrations));
  const remove = [...auto.slice(Math.max(0, keep)), ...mig.filter((m) => !keepNames.has(m.migration)).map((m) => m.file)];
  const gone = new Set(remove);
  return { keep: [...auto, ...mig.map((m) => m.file)].filter((f) => !gone.has(f)), remove };
}

/** Applies the retention policy (dryRun: only reports). Logs what it removes. Returns the plan with { removed }.
 * @param {string} dir @param {{ dryRun?: boolean, log?: (...data: any[]) => void, keep?: number, keepMigrations?: number }} [o] */
export function applyRetention(dir, { dryRun = false, log = console.log, ...opts } = {}) {
  const plan = planRetention(dir, opts);
  const removed = [];
  for (const f of plan.remove) {
    if (dryRun) { log(`[backup] would remove ${f}`); continue; }
    try { rmSync(f, { force: true }); removed.push(f); log(`[backup] retention removed ${f}`); } catch (e) { log(`[backup] retention could not remove ${f}: ${e?.message}`); }
  }
  return { ...plan, removed };
}

/** Consistent copy of db to file (VACUUM INTO), then PRAGMA integrity_check on the copy. A copy that fails is deleted and an error thrown.
 *  Logs size and time. Returns { file, bytes, ms }. */
export function vacuumCopy(db, file, { log = console.log } = {}) {
  const t0 = performance.now();
  // written under another name and renamed once it has passed, so a killed hub never leaves a bad file that counts as a snapshot
  const part = file + ".part";
  if (existsSync(file)) throw new Error(`backup output file already exists: ${file}`);
  rmSync(part, { force: true });
  try {
    db.prepare("VACUUM INTO ?").run(part);
    let verdict = "";
    const copy = new Database(part, { readOnly: true });
    try { verdict = copy.prepare("PRAGMA integrity_check").all().map((r) => Object.values(r)[0]).join("; "); } finally { copy.close(); }
    if (verdict !== "ok") throw new Error(`backup copy failed integrity_check: ${verdict.slice(0, 200)}`);
    renameSync(part, file);
  } catch (e) { rmSync(part, { force: true }); throw e; }
  const r = { file, bytes: statSync(file).size, ms: Math.round(performance.now() - t0) };
  log(`[backup] ${file.split(/[\\/]/).pop()} ${(r.bytes / 1048576).toFixed(1)} MB in ${r.ms} ms, integrity ok`);
  return r;
}

/** Writes a snapshot of db into dir (VACUUM INTO + integrity check) and applies the retention policy. Returns the new file. */
export function snapshot(db, dir, { keep = KEEP, keepMigrations = KEEP_MIGRATIONS, now = new Date(), log = console.log } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `auto-${stamp(now)}.db`);
  vacuumCopy(db, file, { log });
  applyRetention(dir, { keep, keepMigrations, log });
  return file;
}

/** The backup taken right before a migration that touches rows: before-<name>-<time>.db; old ones are pruned by the policy. */
export function migrationBackup(db, dir, name, { now = new Date(), log = console.log } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `before-${name}-${stamp(now)}.db`);
  const r = vacuumCopy(db, file, { log });
  try { applyRetention(dir, { log }); } catch { /* retention is best effort */ }
  return r;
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
        rows[name] = db.prepare(`SELECT COUNT(*) AS n FROM ${tbl(db, String(name))}`).get().n;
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
