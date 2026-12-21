import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCombo, normaliseCombo, reservedReason, clashes, normaliseHotkeys, validateHotkeys, DEFAULTS } from "./hotkeys.mjs";

test("parse and normalise", () => {
  assert.equal(normaliseCombo("shift+ctrl+r"), "Ctrl+Shift+R");
  assert.equal(normaliseCombo("control + f9"), "Ctrl+F9");
  assert.equal(normaliseCombo("Ctrl+Shift+pause"), "Ctrl+Shift+Pause");
  for (const bad of ["", "Ctrl", "Ctrl+Shift", "A+B", "Ctrl+Foo", "F25", "Ctrl+Shift+Alt+X+Y"]) assert.equal(parseCombo(bad).ok, false, bad);
});
test("reserved keys are refused", () => {
  assert.match(reservedReason("Ctrl+C"), /system or the browser/);
  assert.match(reservedReason("R"), /needs Ctrl/);
  assert.equal(reservedReason("F9"), "");
  assert.equal(reservedReason("Ctrl+Shift+R"), "");
});
test("clash detection", () => {
  assert.deepEqual(clashes({ reset: "Ctrl+Shift+R", pause: "shift+ctrl+r", panic: "F9" }), [["reset", "pause"]]);
  assert.deepEqual(clashes(DEFAULTS), []);
});
test("defaults when unset or invalid", () => {
  assert.deepEqual(normaliseHotkeys(null), DEFAULTS);
  assert.equal(normaliseHotkeys({ reset: "nonsense", pause: "Ctrl+F8" }).reset, DEFAULTS.reset);
  assert.equal(normaliseHotkeys({ pause: "Ctrl+F8" }).pause, "Ctrl+F8");
  assert.equal(normaliseHotkeys({ pause: "Ctrl+C" }).pause, DEFAULTS.pause);
});
test("validate for saving", () => {
  assert.equal(validateHotkeys({ reset: "Ctrl+F7" }).cfg.reset, "Ctrl+F7");
  assert.equal(validateHotkeys({ jump: "F1" }).ok, false);
  assert.equal(validateHotkeys({ reset: "Ctrl+V" }).ok, false);
  assert.equal(validateHotkeys({ reset: "Ctrl+Shift+P" }).ok, false);   // clashes with pause default
  assert.equal(validateHotkeys("x").ok, false);
});
