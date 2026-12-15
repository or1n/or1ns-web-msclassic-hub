import { test } from "node:test";
import assert from "node:assert/strict";
import { createTracker, short, duration } from "./exp.mjs";

const SIZE = 1_000_000;                                   // a level of one million EXP
const at = (min, exp) => ({ t: min * 60_000, exp, pct: Math.round((exp / SIZE) * 1e4) / 100 });

test("gained EXP, EXP an hour and the time to the level come from the readings alone", () => {
  const t = createTracker({ windowMs: 5 * 60_000 });
  assert.equal(t.push(at(0, 100_000)), "first");
  for (let m = 1; m <= 10; m++) assert.equal(t.push(at(m, 100_000 + m * 10_000)), "gain");           // 10,000 EXP a minute = 600,000 an hour
  const s = t.stats(10 * 60_000);
  assert.equal(s.gained, 100_000); assert.equal(Math.round(s.perHour), 600_000); assert.equal(Math.round(s.perHourSession), 600_000);
  assert.equal(s.levelSize, SIZE); assert.equal(s.remaining, 800_000);
  assert.equal(Math.round(s.etaMs / 60_000), 80);                                                   // 800,000 left at 10,000 a minute
});

test("the rate of the last minutes follows a change of pace, the session rate does not", () => {
  const t = createTracker({ windowMs: 5 * 60_000 }); t.push(at(0, 0));
  for (let m = 1; m <= 10; m++) t.push(at(m, m * 5_000));                  // slow first: 5,000 a minute
  for (let m = 11; m <= 20; m++) t.push(at(m, 50_000 + (m - 10) * 20_000)); // then 20,000 a minute
  const s = t.stats(20 * 60_000);
  assert.ok(s.perHour > 1_100_000 && s.perHour < 1_300_000, String(s.perHour));         // about 20,000 x 60
  assert.ok(s.perHourSession < s.perHour);
});

test("a level-up is seen when the bar falls back, and what was left of the old level counts", () => {
  const t = createTracker(); t.push(at(0, 900_000));
  t.push(at(1, 980_000)); assert.equal(t.stats(60_000).gained, 80_000);
  assert.equal(t.push({ t: 2 * 60_000, exp: 30_000, pct: 3 }), "level-up");
  const s = t.stats(2 * 60_000); assert.equal(s.levelUps, 1); assert.equal(s.gained, 80_000 + 20_000 + 30_000);
});

test("dying is a loss, not a negative gain, and a misread digit is rejected", () => {
  const t = createTracker(); t.push(at(0, 500_000)); t.push(at(1, 510_000));
  assert.equal(t.push(at(2, 490_000)), "loss"); assert.equal(t.stats(120_000).lost, 20_000); assert.equal(t.stats(120_000).gained, 10_000);
  assert.equal(t.push({ t: 180_000, exp: 4_900_000, pct: 49 }), "rejected");     // 4,900,000 EXP at 49% does not fit a level of one million
  assert.equal(t.stats(180_000).rejected, 1);
});

test("a big sudden jump has to be read twice before it counts", () => {
  const t = createTracker(); t.push(at(0, 100_000));
  assert.equal(t.push(at(1, 600_000)), "waiting"); assert.equal(t.stats(60_000).gained, 0);
  assert.equal(t.push(at(2, 600_000)), "gain"); assert.equal(t.stats(120_000).gained, 500_000);   // a real big reward
});

test("too little time gives no rate instead of a wild one", () => {
  const t = createTracker(); t.push(at(0, 100_000)); t.push({ t: 5_000, exp: 110_000, pct: 11 });
  const s = t.stats(5_000); assert.equal(s.perHour, null); assert.equal(s.etaMs, null);
});

test("the tracker can be saved and restored (a reload goes on where it was)", () => {
  const t = createTracker(); t.push(at(0, 100_000)); t.push(at(1, 110_000));
  const u = createTracker(); u.restore(t.snapshot()); u.push(at(2, 120_000));
  assert.equal(u.stats(120_000).gained, 20_000);
});

test("short numbers and durations", () => {
  assert.equal(short(4_300_000), "4.30 M"); assert.equal(short(12_345), "12.3 k"); assert.equal(short(950), "950"); assert.equal(short(null), "—");
  assert.equal(duration(5_400_000), "1 h 30 min"); assert.equal(duration(125_000), "2 min 5 s"); assert.equal(duration(null), "—");
});
