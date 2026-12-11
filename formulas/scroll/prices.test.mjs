import test from "node:test";
import assert from "node:assert/strict";
import { pickScrollPrice } from "./prices.mjs";
const now = Date.parse("2026-12-11T12:00:00Z"), ago = (h) => new Date(now - h * 36e5).toISOString();
test("fresh asks win", () => assert.equal(pickScrollPrice({ asks: [{ price: 100 }], scanAt: ago(1), sales: [1, 2, 3].map(() => ({ price: 50, sold_at: ago(0.5) })), usual: 70 }, { now }).source, "asks"));
test("recent sales beat an old scan and the usual price", () => {
  const r = pickScrollPrice({ asks: [{ price: 100 }], scanAt: ago(100), sales: [60, 62, 64].map((p, i) => ({ price: p, sold_at: ago(i + 1) })), usual: 90, usualAt: ago(10) }, { now });
  assert.equal(r.source, "sales"); assert.equal(r.price, 62);
});
test("usual only when nothing newer", () => assert.equal(pickScrollPrice({ scanAt: ago(100), sales: [], usual: 90, usualAt: ago(10) }, { now }).source, "usual"));
