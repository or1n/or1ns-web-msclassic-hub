import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPace, nextPace, HOLD_MS } from "./pace.mjs";

test("a 429 makes the gap 30% slower and remembers the pace that was too fast", () => {
  let p = freshPace({ delay: 200 });
  p = nextPace(p, "limit", 429);
  assert.equal(p.limitAt, 200); assert.equal(p.delay, 260); assert.equal(p.hits, 1);
});
test("a block makes it 60% slower", () => {
  const p = nextPace(freshPace({ delay: 200 }), "limit", "blocked");
  assert.equal(p.delay, 320);
});
test("good answers speed it up, never below 1.1 x the learned limit", () => {
  let p = nextPace(freshPace({ delay: 200 }), "limit", 429);
  for (let i = 0; i < 5000; i++) p = nextPace(p, "ok", 200);
  assert.equal(p.delay, 220);
  assert.ok(p.history.length > 1);
});
test("after a block it does not speed up for 30 minutes", () => {
  const t0 = Date.now();
  let p = nextPace(freshPace({ delay: 200 }), "limit", "blocked", t0);
  const held = p.delay;
  for (let i = 0; i < 500; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS - 1000);
  assert.equal(p.delay, held);
  for (let i = 0; i < 120; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS + 1000);
  assert.ok(p.delay < held);
});
test("an old limit is trusted less", () => {
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  const p = freshPace({ delay: 1000, limitAt: 1000, limitAtTs: old });
  assert.ok(p.limitAt < 1000);
});
