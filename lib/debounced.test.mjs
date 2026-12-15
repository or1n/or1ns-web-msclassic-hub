import { test } from "node:test";
import assert from "node:assert/strict";
import { createDebounced } from "./debounced.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("many triggers run once, after the quiet time", async () => {
  let runs = 0; const d = createDebounced(() => { runs++; }, { wait: 40, maxWait: 1000 });
  for (let i = 0; i < 20; i++) { d.trigger(); await sleep(5); }
  assert.equal(runs, 0, "still being asked"); await sleep(80); assert.equal(runs, 1);
});

test("a constant stream still runs by the maximum wait", async () => {
  let runs = 0; const d = createDebounced(() => { runs++; }, { wait: 60, maxWait: 120 });
  for (let i = 0; i < 40; i++) { d.trigger(); await sleep(10); }   // 400 ms of asks, each within the quiet time
  assert.ok(runs >= 2, `ran ${runs} times`);
});

test("a run never overlaps itself, and a request during a run asks for one more", async () => {
  let active = 0, max = 0, runs = 0;
  const d = createDebounced(async () => { active++; max = Math.max(max, active); runs++; await sleep(60); active--; }, { wait: 10, maxWait: 50 });
  d.trigger(); await sleep(30); d.trigger(); await sleep(250);
  assert.equal(max, 1); assert.equal(runs, 2); assert.equal(d.pending(), false);
});

test("a failing run reports the error and the job can run again", async () => {
  let n = 0; const errs = [];
  const d = createDebounced(() => { if (++n === 1) throw new Error("boom"); }, { wait: 10, onDone: (ms, e) => { if (e) errs.push(e.message); } });
  d.trigger(); await sleep(50); d.trigger(); await sleep(50);
  assert.deepEqual(errs, ["boom"]); assert.equal(n, 2);
});
