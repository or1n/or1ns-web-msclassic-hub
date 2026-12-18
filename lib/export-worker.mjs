// Runs the heavy, synchronous SQLite parts of a backup export off the hub's main thread, so the hub keeps answering while a large
// database is copied, scrubbed and checked. Started by lib/export.mjs with { op, ... } in workerData; posts one result message.
import { parentPort, workerData } from "node:worker_threads";
import { Database } from "node:sqlite";
import { statSync } from "node:fs";
import { countRows, scrubSecrets } from "./export.mjs";

const one = (d, sql) => d.prepare(sql).all().map((r) => Object.values(r)[0]);
try {
  const w = workerData;
  if (w.op === "snapshot") {
    const live = new Database(w.live, { readOnly: true });
    try { live.prepare("VACUUM INTO ?").run(w.snap); } finally { live.close(); }
    const excluded = scrubSecrets(w.snap), bytes = statSync(w.snap).size;
    const c = new Database(w.snap, { readOnly: true });
    try { parentPort.postMessage({ ok: true, excluded, bytes, tables: countRows(c), schema_version: Number(c.prepare("PRAGMA user_version").get().user_version), integrity: one(c, "PRAGMA integrity_check").join("; ") }); } finally { c.close(); }
  } else if (w.op === "check") {
    const c = new Database(w.copy, { readOnly: true });
    try { parentPort.postMessage({ ok: true, integrity: one(c, "PRAGMA integrity_check").join("; ") === "ok", foreign_keys: c.prepare("PRAGMA foreign_key_check").all().length === 0, rows: countRows(c) }); } finally { c.close(); }
  }
} catch (e) { parentPort.postMessage({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
