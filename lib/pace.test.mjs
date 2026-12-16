import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPace, nextPace, HOLD_MS, minGap, SAFETY } from "./pace.mjs";

const H = "cozy.markets";   // minimum gap 150 ms
test("every site has a minimum gap that is always kept", () => {
  assert.equal(minGap("cozy.markets"), 150); assert.equal(minGap("meowdb.com"), 1000); assert.equal(minGap("unknown.example"), 600);
  assert.equal(freshPace({ delay: 97, limitAt: 60 }, Date.now(), 3, H).delay, 150, "the pace saved at 97 ms is raised to the minimum");
  assert.equal(freshPace(null, Date.now(), 3, "meowdb.com").delay, 1200);
});
test("a 429 makes the gap at least twice the one that was too fast, a block three times", () => {
  let p = freshPace({ delay: 600 }, Date.now(), 3, H);
  p = nextPace(p, "limit", 429);
  assert.equal(p.limitAt, 600); assert.equal(p.delay, 1200); assert.equal(p.hits, 1);
  assert.equal(nextPace(freshPace({ delay: 600 }, Date.now(), 3, H), "limit", "blocked").delay, 1800);
});
test("good answers speed it up, but never below the minimum or below twice the learned limit", () => {
  let p = nextPace(freshPace({ delay: 600 }, Date.now(), 3, H), "limit", 429, 0);
  for (let i = 0; i < 5000; i++) p = nextPace(p, "ok", 200, HOLD_MS * 10);
  assert.equal(p.delay, 600 * SAFETY);
  let q = freshPace({ delay: 5000 }, Date.now(), 3, H);
  for (let i = 0; i < 20000; i++) q = nextPace(q, "ok", 200);
  assert.equal(q.delay, 150, "with nothing learned it still stops at the minimum");
  assert.ok(q.history.length > 1);
});
test("after a block it does not speed up for two hours", () => {
  const t0 = Date.now();
  let p = nextPace(freshPace({ delay: 600 }, t0, 3, H), "limit", "blocked", t0);
  const held = p.delay;
  for (let i = 0; i < 500; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS - 1000);
  assert.equal(p.delay, held);
  for (let i = 0; i < 300; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS + 1000);
  assert.ok(p.delay <= held);
});
test("an old limit is trusted less, but never below the minimum", () => {
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  const p = freshPace({ delay: 2000, limitAt: 1000, limitAtTs: old }, Date.now(), 3, H);
  assert.ok(p.limitAt < 1000 && p.delay >= 150);
});
