import assert from "node:assert/strict";
import { driftIndex, cheapestDay, lifeCurve, beatsInflation, deflate, smooth, quantile, plays } from "./inflation.mjs";
const close = (a, b, m, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${m}: ${a} != ${b}`);

// a basket growing 2% a day gives a 2% drift
const grow = (p0, r, n, d0 = 100) => Array.from({ length: n }, (_, i) => ({ day: d0 + i, price: p0 * (1 + r) ** i }));
const basket = new Map([...Array(8).keys()].map((i) => [i, grow(1000 * (i + 1), 0.02, 20)]));
const dr = driftIndex(basket, { minItems: 5 });
close(dr.perDay, 0.02, "perDay", 1e-6);
close(dr.perWeek, 1.02 ** 7 - 1, "perWeek", 1e-6);
assert.equal(dr.days.length, 19);

// one wild item does not move the index (trimmed mean)
const wild = new Map(basket); wild.set(99, [{ day: 100, price: 100 }, { day: 101, price: 300 }, { day: 102, price: 90 }]);
close(driftIndex(wild, { minItems: 5 }).perDay, 0.02, "robust to an outlier", 5e-4);

// a gap in days is not turned into a one-day move
const gap = new Map([[1, [{ day: 1, price: 100 }, { day: 5, price: 200 }]]]);
assert.equal(driftIndex(gap, { minItems: 1 }).days.length, 0);

// deflating removes the drift: a price that grows exactly like the index is flat in real terms
const idx = new Map(dr.days.map((x) => [x.day, x.index])); idx.set(100, 1);
const real = deflate(grow(1000, 0.02, 20), idx);
close(real[19].real / real[1].real, 1, "flat in real terms", 1e-6);
const b = beatsInflation(grow(1000, 0.05, 20), idx);
assert.ok(b.real > 0 && b.share > 0.9, "5% a day beats 2% drift");
const l = beatsInflation(grow(1000, 0.0, 20), idx);
assert.ok(l.real < 0, "flat price loses to drift");

// cheapest day: a price that falls then recovers
const dip = [10, 9, 7, 5, 4, 4, 5, 8, 12, 15].map((p, i) => ({ day: 200 + i, price: p * 100 }));
const c = cheapestDay(dip, 200, 202);
assert.ok(c.daysAfterRelease >= 4 && c.daysAfterRelease <= 5, "low near day 4-5");
assert.equal(c.phase, "after the sale");
assert.ok(c.vsStart < -0.5, "dropped over half");
assert.ok(c.vsNow > 2, "now well above the low");
assert.equal(cheapestDay(dip.slice(0, 2), 200), null);

// smoothing keeps length and steadies a spike
const sp = smooth([{ day: 1, price: 10 }, { day: 2, price: 100 }, { day: 3, price: 10 }]);
assert.equal(sp.length, 3); assert.equal(sp[1].price, 10);

// life curve: every item falls to 50% on day 5
const items = [...Array(6).keys()].map((i) => ({ release: 0, pts: [0, 1, 2, 3, 4, 5, 6].map((k) => ({ day: k, price: (1000 + i * 100) * (k < 3 ? 1 : k === 5 ? 0.5 : 0.8) })) }));
const lc = lifeCurve(items, { maxDay: 6 });
close(lc.find((x) => x.k === 5).ratio, 0.5, "day 5 ratio");
assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);

// plays: each kind of item lands in its box
const rows = [
  { id: 1, net: 0.4, share: 0.8, vol: 0.02, perDay: 20 },   // calm, beats, liquid
  { id: 2, net: 0.4, share: 0.8, vol: 0.30, perDay: 1 },    // beats but jumpy and thin
  { id: 3, net: -0.1, share: 0.3, vol: 0.30, perDay: 40 },  // jumpy, liquid, loses: swing
  { id: 4, net: 0.02, share: 0.5, vol: 0.05, perDay: 5 },   // about keeps pace
  { id: 5, net: -0.5, share: 0.1, vol: 0.03, perDay: 2 },   // loses, calm
  { id: 6, net: 0.3, share: 0.7, vol: 0.10, perDay: null }, // liquidity unknown
];
const p = Object.fromEntries(plays(rows).map((r) => [r.id, r.play]));
assert.deepEqual(p, { 1: "hold", 2: "grow", 3: "swing", 4: "pace", 5: "avoid", 6: "hold" });
console.log("inflation tests passed");

// crate lifecycle: every item falls to 60% at 40% of the sale then recovers to 150% after the sale ends
{
  const { phaseCurve, curveAt, timing, forecastRun, rateTier, progress, GRACE_DAYS } = await import("./inflation.mjs");
  const shape = (p) => (p < 0.4 ? 1 - p * 1 : p < 1 ? 0.6 + (p - 0.4) * 0.5 : 0.9 + (p - 1) * 2.4);
  const mk = (len, n) => [...Array(n).keys()].map((i) => ({ id: "i" + len + i, run: len, start: 0, end: len, pts: Array.from({ length: Math.round(len * 2.2) }, (_, d) => ({ day: d, price: 1000 * (1 + i * 0.1) * shape(d / len) })) }));
  const curve = phaseCurve([...mk(14, 6), ...mk(7, 6), ...mk(10, 6)], { minItems: 4 });
  const t = timing(curve, { graceP: 1.5 });
  assert.ok(t.buy.p >= 0.3 && t.buy.p <= 0.5, "learned the low near 40% of the sale: " + t.buy.p);
  assert.ok(t.sell && t.sell.p > 1, "peak after the sale");
  assert.ok(t.edge > 0.5, "buying the low and selling the peak pays: " + t.edge);
  assert.equal(progress(7, 0, 14), 0.5);
  assert.equal(rateTier(0.01), "rare"); assert.equal(rateTier(0.015), "mid"); assert.equal(rateTier(0.03), "common");
  const f = forecastRun({ crate: "x", start: 100, end: 114 }, [{ name: "A", price: 1000, rate: 0.01 }], { all: curve }, 103);
  assert.equal(f.status, "on sale");
  assert.ok(f.items[0].expectedLow < 1000, "from day 3 the price should still fall");
  assert.ok(f.items[0].buyOn >= 103 && f.items[0].buyOn <= 114);
  assert.equal(forecastRun({ start: 100, end: 114 }, [], { all: curve }, 118).status, "grace window");
  assert.equal(forecastRun({ start: 100, end: 114 }, [], { all: curve }, 130).status, "over");
  assert.equal(GRACE_DAYS, 7);
  assert.ok(curveAt(curve, 0.2) > curveAt(curve, 0.4));
  console.log("crate lifecycle tests passed");
}

// recent behaviour: a young item rising 3% a day over a flat market is "rising"; an old one far up and flat is "mature"
{
  const { recentStats, playsNow } = await import("./inflation.mjs");
  const flat = new Map(Array.from({ length: 40 }, (_, i) => [100 + i, 1]));
  const grow = (r, n = 30, p = 1000) => Array.from({ length: n }, (_, i) => ({ day: 100 + i, price: p * (1 + r) ** i }));
  const a = recentStats(grow(0.03), flat), b = recentStats(grow(0), flat);
  assert.ok(Math.abs(a.perDay - 0.03) < 1e-6, "3% a day found");
  assert.ok(Math.abs(b.perDay) < 1e-9 && b.ageDays === 29);
  const out = playsNow([
    { id: 1, recent: a, perDay: 20, nominal: 1.4 },
    { id: 2, recent: { perDay: 0.0, vsBase: 0, ageDays: 80 }, perDay: 20, nominal: 12 },
    { id: 3, recent: { perDay: -0.03, vsBase: -0.2, ageDays: 20 }, perDay: 20, nominal: 0 },
    { id: 4, recent: { perDay: 0.002, vsBase: -0.3, ageDays: 20 }, perDay: 10, nominal: 0.1 },
    { id: 5, recent: null, perDay: null },
  ]);
  assert.deepEqual(out.map((x) => x.play), ["rising", "mature", "falling", "value", "thin"]);
  console.log("recent plays tests passed");
}

// A bucket resting on fewer crates must not set the sell point: a lone x4.7 between x1.0 buckets is smoothed away.
import { timing as timing2, smoothCurve as smooth2 } from "./inflation.mjs";
(() => {   // sell timing ignores a spike from a few crates
  const c = [];
  for (let i = 0; i < 30; i++) { const p = i * 0.1; c.push({ p, ratio: p < 1 ? 1 - p * 0.3 : 1 + (p - 1) * 0.2, runs: 5 }); }
  c.push({ p: 1.75, ratio: 4.7, runs: 3 });
  c.sort((a, b) => a.p - b.p);
  const t = timing2(c, { graceP: 1.5 });
  assert.ok(t.sell.ratio < 1.5, "sell ratio " + t.sell.ratio);
  assert.equal(smooth2([{ p: 0, ratio: 1, runs: 1 }]).length, 1);
})();
