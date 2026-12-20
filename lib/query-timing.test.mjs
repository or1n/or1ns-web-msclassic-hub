// B10: slow queries are timed, logged by shape without values, and kept in a small top list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Database } from "node:sqlite";
import { createQueryTimer, queryShape } from "./query-timing.mjs";

test("the shape drops values", () => {
  assert.equal(queryShape("SELECT * FROM t WHERE name = 'bob''s' AND n = 42 AND id IN (1, 2, 3)"), "SELECT * FROM t WHERE name = ? AND n = ? AND id IN (?...)");
});

test("only queries over the threshold are kept, worst first, and logged without values", () => {
  const seen = [], t = createQueryTimer({ thresholdMs: 50, keep: 2, onSlow: (s, ms) => seen.push([s, ms]) });
  t.record("SELECT 1 FROM a WHERE x = 'secret'", 10);
  t.record("SELECT 1 FROM a WHERE x = 'secret'", 80);
  t.record("SELECT 2 FROM b", 200);
  t.record("SELECT 3 FROM c", 60);
  const s = t.summary();
  assert.equal(s.queries, 4); assert.equal(s.slow, 3);
  assert.deepEqual(s.top.map((e) => e.shape), ["SELECT ? FROM b", "SELECT ? FROM a WHERE x = ?"]);
  assert.ok(!JSON.stringify(seen).includes("secret"));
});

test("instrument times real statements and exec", () => {
  const t = createQueryTimer({ thresholdMs: 0 }), db = t.instrument(new Database(":memory:"));
  db.exec("CREATE TABLE t (v INTEGER)");
  db.prepare("INSERT INTO t VALUES (?)").run(7);
  assert.equal(db.prepare("SELECT v FROM t").get().v, 7);
  assert.equal(db.prepare("SELECT v FROM t").all().length, 1);
  assert.equal(t.summary().queries, 4);
  assert.equal(t.instrument(db), db);
});
