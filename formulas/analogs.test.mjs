import { test } from "node:test";
import assert from "node:assert/strict";
import { trainAnalogs, predictAnalog, featuresAt, perTime, callOf } from "./analogs.mjs";

// two kinds of item: risers (2% a day) and fallers (-2% a day); a new riser should be forecast up, a new faller down
const series = (rate, n = 90) => Array.from({ length: n }, (_, i) => ({ day: 20000 + i, price: 1000 * Math.pow(1 + rate, i) }));
const items = new Map(), stats = new Map();
for (let i = 0; i < 6; i++) { items.set(i, { pts: series(0.02) }); items.set(100 + i, { pts: series(-0.02) }); }
for (const id of items.keys()) stats.set(id, { liq: 5, burn: 0.2, turn: 0.5 });

test("look-alikes carry the outcome of their own kind", () => {
  const m = trainAnalogs(items, null, stats, { horizon: 30, step: 7 });
  assert.ok(m.rows.length > 20);
  const up = predictAnalog(m, featuresAt(series(0.02, 40), 20039, null, { liq: 5, burn: 0.2, turn: 0.5 }, m.mktMedian), { k: 10 });
  const down = predictAnalog(m, featuresAt(series(-0.02, 40), 20039, null, { liq: 5, burn: 0.2, turn: 0.5 }, m.mktMedian), { k: 10 });
  assert.ok(up.q50 > 0.5 && up.up === 1);
  assert.ok(down.q50 < -0.3 && down.up === 0);
  assert.equal(callOf(up).call, "buy");
  assert.equal(callOf(down).call, "sell");
});

test("a 30-day return as a rate a day, hour and minute", () => {
  const r = perTime(Math.pow(1.01, 30) - 1, 30);
  assert.ok(Math.abs(r.day - 0.01) < 1e-9);
  assert.ok(Math.abs(Math.pow(1 + r.hour, 24) - 1.01) < 1e-9);
});
