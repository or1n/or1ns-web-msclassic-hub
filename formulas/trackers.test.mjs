import { test } from "node:test";
import assert from "node:assert/strict";
import { mesoRate, stockUse, cooldownLeft } from "./trackers.mjs";

const H = 3_600_000;
test("meso per hour counts gains and skips spending", () => {
  const r = mesoRate([{ t: 0, v: 1_000_000 }, { t: H / 2, v: 1_500_000 }, { t: H / 2 + 1000, v: 600_000 }, { t: H, v: 1_100_000 }]);
  assert.equal(r.spent, 900_000); assert.equal(r.gained, 1_000_000); assert.equal(r.perHour, 1_000_000);
});
test("meso needs a minute of data", () => { assert.equal(mesoRate([{ t: 0, v: 1 }, { t: 1000, v: 2 }]), null); assert.equal(mesoRate([]), null); });
test("potion use per hour, a refill restarts the series", () => {
  const r = stockUse([{ t: 0, v: 500 }, { t: H, v: 400 }, { t: H + 1, v: 900 }, { t: 2 * H, v: 800 }]);
  assert.equal(Math.round(r.perHour), 100); assert.equal(r.left, 800); assert.equal(Math.round(r.hoursLeft), 8);
});
test("an unchanged stack has no hours left to give", () => { const r = stockUse([{ t: 0, v: 10 }, { t: H, v: 10 }]); assert.equal(r.perHour, 0); assert.equal(r.hoursLeft, null); });
test("cooldown: digits win, the wipe frame is the fallback, nothing is a guess", () => {
  assert.deepEqual(cooldownLeft({ digits: 7, frame: 3, cool: 30 }), { left: 7, source: "digits" });
  assert.deepEqual(cooldownLeft({ frame: 8, cool: 30 }), { left: 15, source: "wipe" });
  assert.equal(cooldownLeft({ frame: 8 }), null); assert.equal(cooldownLeft({ frame: 16, cool: 30 }), null);
});
