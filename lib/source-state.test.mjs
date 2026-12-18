import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync as Database } from "node:sqlite";
import { ALL_MIGRATIONS } from "./db.mjs";
import { nextInterval, recordPoll, getState, validSource, START_S, FLOOR_S, CEIL_S } from "./source-state.mjs";
import { checkBody } from "./ingest-shapes.mjs";

const mem = () => { const db = new Database(":memory:"); for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m20-source-state")) db.exec(m.sql); return db; };

test("changes shorten the interval to the floor, quiet polls lengthen it to the ceiling", () => {
  let s = START_S; for (let i = 0; i < 10; i++) s = nextInterval({ prev_s: s, status: 200, changed: true }).interval_s;
  assert.equal(s, FLOOR_S);
  for (let i = 0; i < 20; i++) s = nextInterval({ prev_s: s, status: 304 }).interval_s;
  assert.equal(s, CEIL_S);
  assert.equal(nextInterval({ status: 200, changed: false }).interval_s, 2700);
});
test("429 and Retry-After push the next poll out", () => {
  const r = nextInterval({ prev_s: 1800, status: 429, retry_after_s: 5000 });
  assert.equal(r.interval_s, 3600); assert.equal(r.wait_s, 5000);
  assert.equal(nextInterval({ prev_s: 1800, status: 500 }).interval_s, 2700);
});
test("recordPoll stores validators and next_ok_at; getState says when a poll may start", () => {
  const db = mem(), t0 = Date.UTC(2026, 0, 1);
  assert.equal(getState(db, "cozy.markets", t0).ok_now, true);
  const a = recordPoll(db, { source: "cozy.markets", status: 200, etag: "W/\"1\"", changed: true }, t0);
  assert.equal(a.etag, "W/\"1\""); assert.equal(a.interval_s, 900); assert.equal(a.changes, 1); assert.equal(a.checks, 1);
  assert.equal(getState(db, "cozy.markets", t0 + 899e3).ok_now, false);
  assert.equal(getState(db, "cozy.markets", t0 + 901e3).ok_now, true);
  const b = recordPoll(db, { source: "cozy.markets", status: 304 }, t0 + 901e3);
  assert.equal(b.etag, "W/\"1\"", "a 304 keeps the validator"); assert.equal(b.changes, 1); assert.equal(b.checks, 2);
  const c = recordPoll(db, { source: "cozy.markets", status: 429, retry_after_s: 7000 }, t0 + 2e6);
  assert.equal(c.ok_now, false); assert.equal(Date.parse(c.next_ok_at), t0 + 2e6 + 7000e3);
});
test("source names and the POST shape", () => {
  assert.ok(validSource("cozy.markets")); assert.ok(!validSource("../x")); assert.ok(!validSource(""));
  assert.equal(checkBody("/api/source-state", { source: "cozy.markets", status: 304 }).ok, true);
  assert.equal(checkBody("/api/source-state", { source: "cozy.markets", status: "x" }).ok, false);
  assert.equal(checkBody("/api/source-state", { status: 200 }).ok, false);
});
