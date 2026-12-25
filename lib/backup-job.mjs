// The daily snapshot, its integrity check and the restore proof are synchronous and slow on a large database, so they run in a worker
// thread with their own read-only connection; the hub keeps answering.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { Database } from "node:sqlite";
import { snapshot, snapshotDue, autoSnapshots, recordRestoreCheck, restoreProof } from "./backup.mjs";

/** The whole job, in this thread: a snapshot when one is due, then the restore proof. @returns {string[]} log lines */
export function runBackup({ live, dir, proof }) {
  const lines = [], log = (m) => lines.push(String(m));
  const due = snapshotDue(dir);
  if (due) {
    const db = new Database(live, { readOnly: true });
    try { log(`[db] snapshot ${snapshot(db, dir, { log })}`); } finally { db.close(); }
  }
  if (due || !restoreProof(proof).ok) {
    const s = autoSnapshots(dir)[0];
    if (s) { const r = recordRestoreCheck(s.file, proof); log(`[db] restore check ${r.ok ? "ok" : "FAILED"} (${s.file.split(/[\\/]/).pop()})`); }
  }
  return lines;
}

let running = null;
/** Same job off the main thread; a second call while one runs joins it. @returns {Promise<string[]>} */
export function backupInWorker(job) {
  return (running ??= new Promise((ok, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { backupJob: job } });
    w.once("message", (m) => (m.ok ? ok(m.lines) : fail(new Error(m.error))));
    w.once("error", fail);
    w.once("exit", (code) => fail(new Error(`backup worker ended without an answer (${code})`)));
  }).finally(() => { running = null; }));
}

if (!isMainThread && workerData?.backupJob) {
  try { parentPort.postMessage({ ok: true, lines: runBackup(workerData.backupJob) }); }
  catch (e) { parentPort.postMessage({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
}
