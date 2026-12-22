// Safe SQL identifiers (A4). Table and column names cannot be bound as parameters, so any name built into SQL
// must be on an allow-list and look like a plain identifier; it is then double-quoted.
const PLAIN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Returns `"name"` when name is in allowList (an array or Set) and is a plain identifier; throws otherwise. */
export function safeIdent(name, allowList) {
  const ok = allowList instanceof Set ? allowList.has(name) : allowList.includes(name);
  if (!ok || !PLAIN.test(name)) throw new Error(`unsafe SQL identifier: ${JSON.stringify(name)}`);
  return `"${name}"`;
}

// Write transactions (B10). The outer one is BEGIN IMMEDIATE: it takes the write lock at the start, so two writers never both read,
// then both try to write and one fails with SQLITE_BUSY halfway. A transaction inside another becomes a SAVEPOINT, so an inner
// rollback undoes only its own part.
const depth = new WeakMap();
/** True for SQLITE_BUSY / SQLITE_LOCKED (another connection holds the write lock past busy_timeout). */
export const isBusy = (e) => /database (table )?is (locked|busy)/i.test(String(e?.message)) || [5, 6].includes(Number(e?.errcode) & 0xff);
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Runs fn and, when it fails with SQLITE_BUSY, tries again (up to `tries` times, waiting 50, 100, 200 ... ms). Any other error is thrown at once. */
export function retryBusy(fn, { tries = 4, waitMs = 50 } = {}) {
  for (let i = 1; ; i++) {
    try { return fn(); } catch (e) { if (!isBusy(e) || i >= tries) throw e; nap(waitMs * 2 ** (i - 1)); }
  }
}
/** A prepared statement kept per connection and SQL text (node:sqlite has no statement cache of its own). For fixed SQL text only. */
const stmts = new WeakMap();
export function prep(db, sql) {
  let m = stmts.get(db); if (!m) stmts.set(db, m = new Map());
  let st = m.get(sql); if (!st) { st = db.prepare(sql); if (m.size >= 500) m.clear(); m.set(sql, st); }
  return st;
}
export function txBegin(db) {
  const d = depth.get(db) || 0;
  if (d) db.exec(`SAVEPOINT sp${d}`); else retryBusy(() => db.exec("BEGIN IMMEDIATE"));
  depth.set(db, d + 1);
}
export function txCommit(db) {
  const d = (depth.get(db) || 1) - 1;
  db.exec(d ? `RELEASE sp${d}` : "COMMIT");
  depth.set(db, d);
}
export function txRollback(db) {
  const d = (depth.get(db) || 1) - 1;
  try { db.exec(d ? `ROLLBACK TO sp${d}; RELEASE sp${d}` : "ROLLBACK"); } finally { depth.set(db, d); }
}
/** Runs fn inside a write transaction (nested: a savepoint) and returns its result; any error rolls it back and is thrown again. */
export function withImmediateTx(db, fn) {
  txBegin(db);
  try { const r = fn(); txCommit(db); return r; } catch (e) { txRollback(db); throw e; }
}

/** Names of the tables in this database: the allow-list for table identifiers. */
export const tableNames = (db) => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
