import { test } from "node:test";
import assert from "node:assert/strict";
import { freshPace, nextPace, HOLD_MS, minGap, STEP, BLOCK_MARGIN, PAR_START, PAR_STEP, PAR_MAX } from "./pace.mjs";

const H = "cozy.markets";   // minimum gap 150 ms
test("every site has a minimum gap that is always kept", () => {
  assert.equal(minGap("cozy.markets"), 150); assert.equal(minGap("meowdb.com"), 1000); assert.equal(minGap("unknown.example"), 600);
  assert.equal(freshPace({ delay: 97, limitAt: 60 }, Date.now(), 3, H).delay, 150);
});
test("a 429 gives 20 ms more than the gap that failed, a block 30 ms", () => {
  const p = nextPace(freshPace({ delay: 600 }, Date.now(), 3, H), "limit", 429);
  assert.equal(p.limitAt, 600); assert.equal(p.delay, 600 + 2 * STEP); assert.equal(p.hits, 1);
  assert.equal(nextPace(freshPace({ delay: 600 }, Date.now(), 3, H), "limit", "blocked").delay, 600 + 3 * STEP);
});
test("each run of good answers is 10 ms faster, down to one step above the failed gap", () => {
  let p = freshPace({ delay: 300 }, Date.now(), 3, H);
  for (let i = 0; i < p.okStep; i++) p = nextPace(p, "ok", 200);
  assert.equal(p.delay, 290);
  p = nextPace(p, "limit", 429, 0); const failed = p.limitAt;
  for (let i = 0; i < 5000; i++) p = nextPace(p, "ok", 200, HOLD_MS * 10);
  assert.equal(p.delay, failed + STEP);
  let q = freshPace({ delay: 400 }, Date.now(), 3, H);
  for (let i = 0; i < 20000; i++) q = nextPace(q, "ok", 200);
  assert.equal(q.delay, 150, "with nothing learned it still stops at the minimum");
});
test("after a block it does not speed up for two hours", () => {
  const t0 = Date.now();
  let p = nextPace(freshPace({ delay: 600 }, t0, 3, H), "limit", "blocked", t0);
  const held = p.delay;
  for (let i = 0; i < 500; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS - 1000);
  assert.equal(p.delay, held);
  for (let i = 0; i < 300; i++) p = nextPace(p, "ok", 200, t0 + HOLD_MS + 1000);
  assert.ok(p.delay < held);
});
test("an old limit is trusted less, but never below the minimum", () => {
  const old = new Date(Date.now() - 31 * 864e5).toISOString();
  const p = freshPace({ delay: 2000, limitAt: 1000, limitAtTs: old }, Date.now(), 3, H);
  assert.ok(p.limitAt < 1000 && p.delay >= 150);
});
test("the gap that got a block is never used again, even after a year", () => {
  let p = nextPace(freshPace({ delay: 300 }, Date.now(), 3, H), "limit", "blocked", 0);
  assert.equal(p.blockAt, 300);
  for (let i = 0; i < 20000; i++) p = nextPace(p, "ok", 200, HOLD_MS * 10);
  assert.equal(p.delay, 300 + BLOCK_MARGIN);
  const later = freshPace(p, Date.now() + 365 * 864e5, 3, H);
  assert.ok(later.delay >= 300 + BLOCK_MARGIN);
});
test("parallel requests: the cap drops after a slow-down with several in flight and rises after clean answers at the cap", () => {
  let p = freshPace({ delay: 600 }, Date.now(), 3, H); assert.equal(p.parallelCap, PAR_START);
  for (let i = 0; i < PAR_STEP; i++) p = nextPace(p, "ok", 200, Date.now(), 0, { parallel: p.parallelCap, ms: 300 });
  assert.equal(p.parallelCap, PAR_START + 1, "a clean run at the cap allows one more");
  p = nextPace(p, "limit", 429, Date.now(), 0, { parallel: 3 }); assert.equal(p.parallelCap, 2, "a slow-down with 3 in flight allows 2");
  p = nextPace(p, "limit", 429, 0, 0, { parallel: 1 }); assert.equal(p.parallelCap, 2, "one in flight: parallelism was not the cause");
  for (let i = 0; i < PAR_STEP * 20; i++) p = nextPace(p, "ok", 200, Date.now() + HOLD_MS * 5, 0, { parallel: p.parallelCap });
  assert.ok(p.parallelCap <= PAR_MAX);
  assert.equal(p.avgMs, 300);
});

test("an hour-long wait is learned as a quota: later pace never goes faster than the window allows", async () => {
  const { nextPace, PACE0 } = await import("./pace.mjs");
  let p = { ...PACE0, delay: 170, floor: 150 }, t = 1e12;
  for (let i = 0; i < 300; i++) p = nextPace(p, "ok", 200, t += 200);
  p = nextPace(p, "limit", 429, t += 200, 3600000);
  assert.ok(p.quotaMs >= 3600000 / 300 / 0.8 - 1, "quota gap learned from 300 answers per hour");
  assert.ok(p.delay >= p.quotaMs, "delay raised to the quota gap");
  for (let i = 0; i < 400; i++) p = nextPace(p, "ok", 200, t += 4000000 + i);
  assert.ok(p.delay >= p.quotaMs, "never sped up below the quota gap");
});
