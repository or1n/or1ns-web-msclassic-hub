import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPace, nextPace } from "./pace.mjs";

test("a 429 doubles the gap and remembers the pace that was too fast", () => {
  let p = freshPace({ delay: 200 });
  p = nextPace(p, "limit", 429);
  assert.equal(p.limitAt, 200); assert.equal(p.delay, 400); assert.equal(p.hits, 1);
});
test("good answers speed it up, never below 1.25 x the learned limit", () => {
  let p = nextPace(freshPace({ delay: 200 }), "limit", 429);
  for (let i = 0; i < 500; i++) p = nextPace(p, "ok", 200);
  assert.equal(p.delay, 250);
  assert.ok(p.history.length > 1);
});
test("an old limit is trusted less", () => {
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  const p = freshPace({ delay: 1000, limitAt: 1000, limitAtTs: old });
  assert.ok(p.limitAt < 1000);
});
