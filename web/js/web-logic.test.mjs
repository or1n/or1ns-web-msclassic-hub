import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeq, failedCount, matchesSub, NO_SUB } from "./web-logic.mjs";

test("createSeq: only the newest request is current", () => {
  const s = createSeq(), a = s.next(), b = s.next();
  assert.equal(s.current(a), false);
  assert.equal(s.current(b), true);
});

test("matchesSub: the marker selects rows without a sub-category", () => {
  assert.equal(matchesSub({ sub: null }, NO_SUB), true);
  assert.equal(matchesSub({ sub: "Hat" }, NO_SUB), false);
  assert.equal(matchesSub({ sub: "Hat" }, "Hat"), true);
});

test("failedCount: skipped counts even with an empty failed list", () => {
  assert.equal(failedCount({ failed: [], skipped: [1, 2] }), 2);
  assert.equal(failedCount({ failed: [1], failed_count: 40 }), 40);
  assert.equal(failedCount({}), 0);
});
