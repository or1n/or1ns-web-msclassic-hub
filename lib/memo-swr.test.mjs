import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemo } from "./memo.mjs";

test("getSwr: cold builds sync, expired serves stale and rebuilds in the background", async () => {
  let t = 0; const m = createMemo({ now: () => t });
  const sync = () => ({ n: 1 }), later = async () => ({ n: 2 });
  assert.equal(m.getSwr("k", { ttl: 100 }, sync, later).value.n, 1);
  t = 50; assert.equal(m.getSwr("k", { ttl: 100 }, sync, later).value.n, 1);
  t = 150;
  assert.equal(m.getSwr("k", { ttl: 100 }, sync, later).value.n, 1);   // stale answer at once
  assert.equal(m.rebuilding("k"), true);
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.equal(m.getSwr("k", { ttl: 100 }, sync, later).value.n, 2);
});

test("getSwr: a failed background rebuild keeps the old answer and waits before retrying", async () => {
  let t = 0, tries = 0, errs = 0; const m = createMemo({ now: () => t });
  const bad = async () => { tries++; throw new Error("x"); };
  m.getSwr("k", { ttl: 10 }, () => ({ n: 1 }), bad);
  t = 20; m.getSwr("k", { ttl: 10 }, () => ({ n: 1 }), bad, { onError: () => errs++ });
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  t = 25; assert.equal(m.getSwr("k", { ttl: 10 }, () => ({ n: 1 }), bad).value.n, 1);
  assert.equal(tries, 1); assert.equal(errs, 1);
});
