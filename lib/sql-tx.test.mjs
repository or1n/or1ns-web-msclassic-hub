// B10: write transactions take the lock up front, nest as savepoints, and roll back cleanly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Database } from "node:sqlite";
import { withImmediateTx } from "./sql.mjs";

const fresh = () => { const db = new Database(":memory:"); db.exec("CREATE TABLE t (v INTEGER)"); return db; };
const count = (db) => db.prepare("SELECT COUNT(*) AS n FROM t").get().n;

test("commits and returns the result", () => {
  const db = fresh();
  assert.equal(withImmediateTx(db, () => { db.prepare("INSERT INTO t VALUES (1)").run(); return "ok"; }), "ok");
  assert.equal(count(db), 1);
});

test("an error rolls everything back", () => {
  const db = fresh();
  assert.throws(() => withImmediateTx(db, () => { db.prepare("INSERT INTO t VALUES (1)").run(); throw new Error("boom"); }), /boom/);
  assert.equal(count(db), 0);
});

test("a failing inner transaction undoes only its own part", () => {
  const db = fresh();
  withImmediateTx(db, () => {
    db.prepare("INSERT INTO t VALUES (1)").run();
    assert.throws(() => withImmediateTx(db, () => { db.prepare("INSERT INTO t VALUES (2)").run(); throw new Error("inner"); }));
    db.prepare("INSERT INTO t VALUES (3)").run();
  });
  assert.deepEqual(db.prepare("SELECT v FROM t ORDER BY v").all().map((r) => r.v), [1, 3]);
});

import { retryBusy, isBusy, prep } from "./sql.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("retryBusy retries a busy error, not another one; isBusy reads a real lock error", () => {
  let n = 0;
  assert.equal(retryBusy(() => { if (++n < 3) throw Object.assign(new Error("database is locked"), { errcode: 5 }); return "done"; }, { waitMs: 1 }), "done");
  assert.equal(n, 3);
  n = 0;
  assert.throws(() => retryBusy(() => { n++; throw new Error("syntax error"); }, { waitMs: 1 }), /syntax/);
  assert.equal(n, 1);
  assert.throws(() => retryBusy(() => { throw new Error("database is locked"); }, { tries: 2, waitMs: 1 }), /locked/);
  const dir = mkdtempSync(join(tmpdir(), "busy-"));
  try {
    const a = new Database(join(dir, "x.db")), b = new Database(join(dir, "x.db"));
    a.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (v INTEGER)"); b.exec("PRAGMA busy_timeout = 0");
    a.exec("BEGIN IMMEDIATE");
    let err; try { b.exec("BEGIN IMMEDIATE"); } catch (e) { err = e; }
    assert.ok(err && isBusy(err), String(err?.message));
    a.exec("COMMIT"); a.close(); b.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("prep returns the same statement for the same SQL on one connection", () => {
  const db = fresh(), other = fresh();
  assert.equal(prep(db, "SELECT 1 AS x"), prep(db, "SELECT 1 AS x"));
  assert.notEqual(prep(db, "SELECT 1 AS x"), prep(other, "SELECT 1 AS x"));
  assert.equal(prep(db, "SELECT COUNT(*) AS n FROM t").get().n, 0);
});
