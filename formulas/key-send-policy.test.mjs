import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalKey, createLimiter } from "./key-send-policy.mjs";

test("canonicalKey accepts game keys and refuses the rest", () => {
  assert.equal(canonicalKey("a"), "A");
  assert.equal(canonicalKey("5"), "5");
  assert.equal(canonicalKey(" "), "Space");
  assert.equal(canonicalKey("ctrl"), "Control");
  assert.equal(canonicalKey("f12"), "F12");
  assert.equal(canonicalKey("PageDown"), "PageDown");
  for (const bad of ["", "F13", "Meta", "Enter", "Tab", "ab", null, undefined, "F0"]) assert.equal(canonicalKey(bad), null, String(bad));
});

test("limiter: rule gap, per-minute cap, window slides", () => {
  const l = createLimiter({ perRuleMs: 1000, perMinute: 3 });
  assert.equal(l.allow("hp", 0).ok, true);
  assert.deepEqual(l.allow("hp", 500), { ok: false, reason: "rule cool-down" });
  assert.equal(l.allow("mp", 600).ok, true);
  assert.equal(l.allow("hp", 1500).ok, true);
  assert.deepEqual(l.allow("mp", 3000), { ok: false, reason: "rate limit" });
  assert.equal(l.allow("mp", 61_000).ok, true);
  assert.deepEqual(l.allow("", 99_000), { ok: false, reason: "no rule" });
});
