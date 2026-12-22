import { test } from "node:test";
import assert from "node:assert/strict";
import { missingKeys, mergeBoxes } from "./vitals-missing.mjs";

test("EXP missing after HP and MP were found is reported, and a later scan adds it without dropping them", () => {
  const first = mergeBoxes(null, { hp: { box: 1 }, mp: { box: 2 }, exp: null });
  assert.deepEqual(missingKeys(first), ["exp"]);
  const next = mergeBoxes(first, { hp: null, mp: null, exp: { box: 3 } });
  assert.deepEqual(missingKeys(next), []);
  assert.equal(next.hp.box, 1);
});
