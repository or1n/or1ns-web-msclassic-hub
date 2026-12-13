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
