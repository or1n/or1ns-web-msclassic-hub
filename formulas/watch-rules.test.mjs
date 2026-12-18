import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, freshState, measure } from "./watch-rules.mjs";
import { normalize, keyFor, fromOldVitals } from "./watch-settings.mjs";
import { indexMaps, matchMap, createMapClock, distance } from "./map-name.mjs";

const rules = (o = {}) => normalize({ rules: { keysEnabled: o.keys, list: [{ id: "a", area: "hp", below: 30, press: { enabled: o.press, key: "Home", cooldownMs: 5000 } }] } }).rules;

test("settings: complete, bounded, keys off by default", () => {
  const n = normalize(null);
  assert.equal(n.rules.keysEnabled, false); assert.equal(n.vitals.windowMs, 300_000); assert.equal(n.scale, 1);
  assert.equal(normalize({ scale: 3.51 }).scale, 3.51); assert.equal(normalize({ scale: 99 }).scale, 8);
  assert.equal(normalize({ rules: { list: [{ area: "x", press: { enabled: "yes" } }] } }).rules.list[0].press.enabled, false);
  assert.equal(keyFor("Main Char!"), "msclassic.maplewatch.v1.main-char-"); assert.equal(keyFor(""), "msclassic.maplewatch.v1.default");
  assert.equal(fromOldVitals({ windowMs: 900_000, sprites: false }).vitals.sprites, false);
});
test("rule: alerts once when it goes below, again after it recovered", () => {
  const r = rules(), st = freshState();
  assert.equal(evaluate(r, { hp: { cur: 50, max: 100 } }, st, 0).alerts.length, 0);
  assert.equal(evaluate(r, { hp: { cur: 20, max: 100 } }, st, 1000).alerts.length, 1);
  assert.equal(evaluate(r, { hp: { cur: 10, max: 100 } }, st, 2000).alerts.length, 0);
  assert.equal(evaluate(r, { hp: { cur: 90, max: 100 } }, st, 3000).cleared.length, 1);
  assert.equal(evaluate(r, { hp: { cur: 10, max: 100 } }, st, 4000).alerts.length, 1);
});
test("rule: a value rule and a missing reading", () => {
  const r = normalize({ rules: { list: [{ id: "v", area: "mp", mode: "value", below: 100 }] } }).rules;
  assert.equal(measure(r.list[0], { cur: 40, max: 500 }), 40);
  assert.equal(evaluate(r, { mp: null }, freshState(), 0).alerts.length, 0);
});
test("keys: never without the stop switch, the rule's own switch and the cool-down", () => {
  const low = { hp: { cur: 5, max: 100 } };
  assert.equal(evaluate(rules({ keys: false, press: true }), low, freshState(), 0).presses.length, 0);
  assert.equal(evaluate(rules({ keys: true, press: false }), low, freshState(), 0).presses.length, 0);
  const r = rules({ keys: true, press: true }), st = freshState();
  assert.equal(evaluate(r, low, st, 10_000).presses.length, 1);
  assert.equal(evaluate(r, low, st, 12_000).presses.length, 0);     // cool-down
  assert.equal(evaluate(r, low, st, 15_001).presses.length, 1);
  assert.equal(evaluate(r, { hp: null }, freshState(), 0).presses.length, 0);
});
test("map: corrects a misread title and refuses the unsure ones", () => {
  const idx = indexMaps([{ id: 1, name: "Mushroom Town - West Entrance" }, { id: 2, name: "Henesys" }, { id: 3, name: "Hidden Street" }, { id: 4, name: "Hidden Street" }]);
  assert.equal(matchMap("Henes_s", idx).id, 2);
  assert.equal(matchMap("Mushroom Town West Entrance", idx).id, 1);
  assert.equal(matchMap("Hidden Street", idx), null);    // two maps share it
  assert.equal(matchMap("Zzzz", idx), null);
  assert.equal(distance("kitten", "sitting"), 3);
});
test("map clock: needs two reads in a row, counts seconds", () => {
  const c = createMapClock();
  c.push(2, 0); assert.equal(c.current, null); c.push(2, 1000); assert.equal(c.current, 2);
  c.push(2, 6000); c.push(9, 7000); assert.equal(c.current, 2);          // one stray read
  assert.equal(c.seconds()[2], 6);
});
