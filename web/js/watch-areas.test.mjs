import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WATCH_AREAS, areaIdOfKind, areaLabel } from "./watch-areas.mjs";

test("the JSON for MWatch lists the same names as the page constant", () => {
  const j = JSON.parse(readFileSync(new URL("../../formulas/watch-area-names.json", import.meta.url), "utf8"));
  assert.deepEqual(j, WATCH_AREAS.map(({ id, name, group, tone }) => ({ id, name, group, tone })));
});
test("read kinds map to areas and labels carry the name", () => {
  assert.equal(areaIdOfKind("level"), "vitals"); assert.equal(areaIdOfKind("buff"), "buff"); assert.equal(areaIdOfKind("hp"), "hp"); assert.equal(areaIdOfKind("zzz"), null);
  assert.equal(areaLabel("map", "Henesys"), "Map watch area: Henesys"); assert.equal(areaLabel("buff"), "Buff watch area");
});
import { layoutWord } from "./watch-areas.mjs";
test("the map layout words: no minimap counts as closed", () => {
  assert.equal(layoutWord("open"), "open panel"); assert.equal(layoutWord("closed"), "closed bar"); assert.match(layoutWord(""), /no minimap.*closed/); assert.match(layoutWord(undefined), /closed/);
});
