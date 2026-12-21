import test from "node:test";
import assert from "node:assert/strict";
import { matchScore, pctOf, isBelow, stepThreshold, stepBuff, IDLE } from "./watch-threshold.mjs";

test("match score maps error to 0..1", () => {
  assert.equal(matchScore(0), 1); assert.equal(matchScore(80), 0); assert.equal(matchScore(200), 0); assert.equal(matchScore(40), 0.5); assert.equal(matchScore(NaN), 0);
});
test("percent and below", () => {
  assert.equal(pctOf(50, 200), 25); assert.equal(pctOf(5, 0), null); assert.equal(pctOf(-1, 10), null);
  assert.equal(isBelow(29, 30), true); assert.equal(isBelow(30, 30), false); assert.equal(isBelow(null, 30), false);
});
test("alert turns on below and off at once above", () => {
  let s = IDLE, r;
  r = stepThreshold(s, { reading: 60, below: 30, now: 1 }); assert.equal(r.changed, false);
  r = stepThreshold(s, { reading: 20, below: 30, now: 2 }); assert.equal(r.event, "on"); s = r.state; assert.equal(s.since, 2);
  r = stepThreshold(s, { reading: 25, below: 30, now: 3 }); assert.equal(r.changed, false); assert.equal(r.state.since, 2);
  r = stepThreshold(s, { reading: 30, below: 30, now: 4 }); assert.equal(r.event, "off"); assert.equal(r.state.on, false);
});
test("unreadable keeps the state; hysteresis only delays turn-on", () => {
  const on = { on: true, since: 1 };
  assert.equal(stepThreshold(on, { reading: null, below: 30 }).state, on);
  assert.equal(stepThreshold(IDLE, { reading: 29, below: 30, hysteresis: 3 }).changed, false);
  assert.equal(stepThreshold(IDLE, { reading: 26, below: 30, hysteresis: 3 }).event, "on");
  assert.equal(stepThreshold(on, { reading: 31, below: 30, hysteresis: 3 }).event, "off");
});
test("buff: gone, then re-cast clears at once", () => {
  let r = stepBuff(IDLE, true); assert.equal(r.changed, false);
  r = stepBuff(IDLE, false, 5); assert.equal(r.event, "on");
  r = stepBuff(r.state, false, 6); assert.equal(r.changed, false);
  r = stepBuff(r.state, true, 7); assert.equal(r.event, "off"); assert.equal(r.state.on, false);
});

test("100 ms ticks: on at the first tick below, off at the first tick at or above; cheap per tick", () => {
  const readings = [50, 40, 29, 28, 27, 29, 31, 45]; let s = IDLE; const ev = [];
  readings.forEach((reading, i) => { const r = stepThreshold(s, { reading, below: 30, now: i * 100 }); s = r.state; if (r.event) ev.push([i, r.event]); });
  assert.deepEqual(ev, [[2, "on"], [6, "off"]]);
  const t0 = performance.now(); for (let i = 0; i < 100000; i++) stepThreshold(IDLE, { reading: i % 100, below: 30 });
  assert.ok(performance.now() - t0 < 500);
});
