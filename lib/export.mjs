// Export of the hub's own data as ONE file with a manifest (backup you can carry away and prove).
// Format ("msclassic-hub-export" v1): line 1 is the manifest as JSON ending in a newline (at most 64 KB), the rest is a SQLite database.
// The database is a consistent snapshot made with VACUUM INTO (lib/backup.mjs machinery), never a copy of the live file.
// Anything that looks like a secret (tables or columns named token, secret, password, credential, cookie, session) is removed from the copy first.
// verifyExport() proves a file: hash, size, integrity_check, foreign_key_check and the row counts of the manifest.
import { Database } from "node:sqlite";
import { tbl, tableInfo } from "./sql-ident.mjs";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, mkdtempSync, rmSync, statSync, readdirSync, openSync, readSync, closeSync, writeFileSync, readFileSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { Worker } from "node:worker_threads";

// the heavy SQLite work runs in a worker thread (lib/export-worker.mjs) so the hub keeps serving; resolves with the worker's one message
const inWorker = (workerData) => new Promise((ok, fail) => { const w = new Worker(new URL("./export-worker.mjs", import.meta.url), { workerData }); w.once("message", (m) => (m.ok ? ok(m) : fail(new Error(m.error)))); w.once("error", fail); w.once("exit", (code) => fail(new Error(`export worker ended without an answer (${code})`))); });

export const FORMAT = "msclassic-hub-export";
export const MANIFEST_MAX = 64 * 1024;
export const EXPORT_MAX = Number(process.env.MSC_EXPORT_MAX) || 2 * 1024 ** 3;   // bytes of the database inside one export
const KEEP = 2;
// whole words only: "session" alone is a login session; mwatch_sessions is training history and stays
const SECRET = /(^|_)(tokens?|secrets?|passw(or)?ds?|credentials?|cookies?|api_?keys?)($|_)|^sessions?$/i;
const q = (/** @type {any} */ n) => `"${String(n).replace(/"/g, "")}"`;

const sha256File = (file) => new Promise((ok, fail) => { const h = createHash("sha256"); createReadStream(file).on("data", (c) => h.update(c)).on("end", () => ok(h.digest("hex"))).on("error", fail); });

/** Row counts of every table of an open database. */
export function countRows(db) {
  const rows = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) rows[name] = db.prepare(`SELECT COUNT(*) AS n FROM ${tbl(db, String(name))}`).get().n;
  return rows;
}

/** Removes secret-looking tables and columns from a snapshot copy. Returns what was removed. */
export function scrubSecrets(file) {
  const removed = [];
  const db = new Database(file);
  try {
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
      if (SECRET.test(String(name))) { db.exec(`DROP TABLE ${q(name)}`); removed.push(String(name)); continue; }
      for (const c of /** @type {any[]} */ (tableInfo(db, String(name)))) if (SECRET.test(c.name)) { try { db.exec(`UPDATE ${q(name)} SET ${q(c.name)} = NULL`); removed.push(`${name}.${c.name}`); } catch { /* a NOT NULL column: leave the table out instead */ db.exec(`DROP TABLE ${q(name)}`); removed.push(String(name)); break; } }
    }
    if (removed.length) db.exec("VACUUM");
  } finally { db.close(); }
  return removed;
}

/** Makes the export file in dir (the newest KEEP are kept). Returns { file, manifest }. Synchronous snapshot, then an async hash. */
export async function buildExport(db, dir, { now = new Date(), hubVersion = null, max = EXPORT_MAX } = {}) {
  mkdirSync(dir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "export-"));
  let part = null;
  try {
    const snap = join(work, "snapshot.db");
    const live = /** @type {any} */ (db).location?.();   // a file database is copied by the worker; an in-memory one in this thread
    let r;
    if (live) r = await inWorker({ op: "snapshot", live, snap });
    else { db.prepare("VACUUM INTO ?").run(snap); const excluded = scrubSecrets(snap), c = new Database(snap, { readOnly: true }); try { r = { excluded, bytes: statSync(snap).size, tables: countRows(c), schema_version: Number(c.prepare("PRAGMA user_version").get().user_version), integrity: c.prepare("PRAGMA integrity_check").all().map((x) => Object.values(x)[0]).join("; ") }; } finally { c.close(); } }
    const { excluded, bytes, tables, schema_version, integrity } = r;
    if (bytes > max) throw Object.assign(new Error(`export is ${bytes} bytes, over the cap of ${max}`), { status: 413 });
    const sha256 = await sha256File(snap);
    if (integrity !== "ok") throw new Error("snapshot failed integrity_check: " + integrity.slice(0, 200));
    const manifest = { format: FORMAT, format_version: 1, created_at: now.toISOString(), hub_version: hubVersion, schema_version, bytes, sha256, tables, row_total: Object.values(tables).reduce((a, n) => a + n, 0), excluded };
    const name = `msclassic-export-${now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}.mscx`;
    const file = join(dir, name), tmp = (part = file + ".part");
    const head = JSON.stringify(manifest) + "\n";
    await pipeline(Readable.from([Buffer.from(head)]), createWriteStream(tmp));
    const out = createWriteStream(tmp, { flags: "a" });
    await pipeline(createReadStream(snap), out);
    renameSync(tmp, file);
    writeFileSync(join(dir, "last.json"), JSON.stringify({ file: name, ...manifest, size: head.length + bytes }) + "\n");
    const old = readdirSync(dir).filter((n) => /^msclassic-export-.*\.mscx$/.test(n)).sort().reverse().slice(KEEP);
    for (const n of old) rmSync(join(dir, n), { force: true });
    return { file, manifest, size: head.length + bytes };
  } finally { if (part) rmSync(part, { force: true }); rmSync(work, { recursive: true, force: true }); }
}

/** Reads the manifest line of an export file. Returns { manifest, offset }. */
export function readManifest(file) {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(Math.min(MANIFEST_MAX, statSync(file).size));
    readSync(fd, buf, 0, buf.length, 0);
    const nl = buf.indexOf(10);
    if (nl < 0) throw new Error("no manifest line (not an export file)");
    const manifest = JSON.parse(buf.subarray(0, nl).toString("utf8"));
    if (manifest?.format !== FORMAT) throw new Error("not a " + FORMAT + " file");
    return { manifest, offset: nl + 1 };
  } finally { closeSync(fd); }
}

/** Proves an export file: size and sha256 of the database part, integrity_check, foreign_key_check and the manifest's row counts. Never throws. */
export async function verifyExport(file) {
  const t0 = performance.now(), work = mkdtempSync(join(tmpdir(), "verify-"));
  const res = { ok: false, file, checks: {}, ms: 0 };
  try {
    const { manifest, offset } = readManifest(file);
    const copy = join(work, "db.sqlite");
    const h = createHash("sha256");
    let n = 0;
    const src = createReadStream(file, { start: offset });
    src.on("data", (c) => { h.update(c); n += c.length; });
    await pipeline(src, createWriteStream(copy));
    res.checks.size = n === manifest.bytes;
    res.checks.sha256 = h.digest("hex") === manifest.sha256;
    if (res.checks.size && res.checks.sha256) {
      const c = await inWorker({ op: "check", copy });
      res.checks.integrity = c.integrity;
      res.checks.foreign_keys = c.foreign_keys;
      res.checks.counts = Object.keys(manifest.tables).length === Object.keys(c.rows).length && Object.entries(manifest.tables).every(([t, n]) => c.rows[t] === n);
    }
    res.ok = Object.values(res.checks).length >= 5 && Object.values(res.checks).every(Boolean);
    res.manifest = { created_at: manifest.created_at, schema_version: manifest.schema_version, row_total: manifest.row_total, bytes: manifest.bytes };
  } catch (e) { res.error = String(e?.message || e).slice(0, 300); }
  finally { rmSync(work, { recursive: true, force: true }); res.ms = Math.round(performance.now() - t0); }
  return res;
}

/** The last export made in dir: { file, created_at, size, sha256, schema_version, row_total } or null; and the last verify result. */
export function exportStatus(dir) {
  let last = null, verify = null;
  try { const j = JSON.parse(readFileSync(join(dir, "last.json"), "utf8")); last = { file: j.file, created_at: j.created_at, size: j.size, sha256: j.sha256, schema_version: j.schema_version, row_total: j.row_total, excluded: j.excluded }; } catch { /* none yet */ }
  try { verify = JSON.parse(readFileSync(join(dir, "verify.json"), "utf8")); } catch { /* none yet */ }
  if (verify && last && verify.file !== last.file) verify = null;
  return { last, verify };
}
export function recordVerify(dir, r, at = new Date()) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "verify.json"), JSON.stringify({ file: r.file ? r.file.split(/[\\/]/).pop() : null, ok: r.ok, checks: r.checks, error: r.error || null, at: at.toISOString(), ms: r.ms }) + "\n");
}
export const exportDir = (DATA) => join(DATA, "exports");
export const dirOf = dirname;
