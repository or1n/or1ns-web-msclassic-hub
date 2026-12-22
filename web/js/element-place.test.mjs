import { test } from "node:test";
import assert from "node:assert/strict";
import { PLACES, placeOf, setPlace, keepPlace, keepIcon } from "./element-place.mjs";
import { normalizeElement } from "../../formulas/overlay-v4.mjs";
import { layoutDocument } from "../../formulas/overlay-layout.mjs";

const make = () => normalizeElement({ id: "a", kind: "alert", parts: { icon: { size: 6 }, key: { size: 50 }, text: { str: "Low HP" } }, place: { anchor: "middle-center", dx: 0, dy: -12 } });
const at = (el) => layoutDocument({ elements: [el], groups: [] }, { W: 1920, H: 1080 }).a.parts;

test("every place round-trips with its nudge, for key and text", () => {
  for (const part of ["key", "text"]) for (const [name] of PLACES) { const e = make(); setPlace(e, part, name, 7, -3); assert.deepEqual(placeOf(e, part), { name, x: 7, y: -3 }, `${part} ${name}`); }
});
test("a key beside the icon touches it from outside", () => {
  const e = make(); setPlace(e, "key", "right"); let p = at(e); assert.ok(Math.abs(p.key[0] - (p.icon[0] + p.icon[2])) < 0.1);
  setPlace(e, "key", "above"); p = at(e); assert.ok(Math.abs(p.key[1] + p.key[3] - p.icon[1]) < 0.1);
  keepPlace(e, () => { e.parts.key.size = 80; }); p = at(e); assert.ok(Math.abs(p.key[1] + p.key[3] - p.icon[1]) < 0.1);
});
test("moving a part keeps the icon still", () => {
  const e = make(), before = at(e).icon;
  keepIcon(e, () => setPlace(e, "key", "left", -40, 0));
  const after = at(e).icon;
  assert.ok(Math.abs(after[0] - before[0]) < 0.3 && Math.abs(after[1] - before[1]) < 0.3);
});
