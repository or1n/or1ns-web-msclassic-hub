import { test } from "node:test";
import assert from "node:assert/strict";
import { TEMPLATES, addFromTemplate, duplicateElement, moveElement, removeElement, setGroupMode, copyElementStyle, uniqueId } from "./element-presets.mjs";
import { normalizeV4, validateV4 } from "../../formulas/overlay-v4.mjs";

test("every template makes a valid element and a valid document, in the right group", () => {
  const doc = normalizeV4(null);
  for (const [k, t] of Object.entries(TEMPLATES)) { const e = addFromTemplate(doc, k); assert.ok(e, k); assert.equal(e.group, t.tab === "alerts" ? "alerts" : "vitals"); assert.equal(e.kind, t.tab === "alerts" ? "alert" : "panel"); }
  assert.deepEqual(validateV4(normalizeV4(doc)).errors, []);
});
test("ids stay unique; duplicate, move, remove; the 64 cap", () => {
  const doc = normalizeV4(null); addFromTemplate(doc, "hp-low"); addFromTemplate(doc, "hp-low");
  assert.deepEqual(doc.elements.map((a) => a.id), ["hp-low", "hp-low-2"]); assert.equal(uniqueId("Bad Id!", []), "bad-id");
  const c = duplicateElement(doc, "hp-low"); assert.equal(doc.elements[1], c); assert.match(c.id, /^[a-z0-9-]{1,32}$/);
  assert.ok(moveElement(doc, c.id, 1)); assert.ok(!moveElement(doc, doc.elements[0].id, -1)); assert.ok(removeElement(doc, c.id)); assert.equal(doc.elements.length, 2);
  for (let i = 0; i < 70; i++) addFromTemplate(doc, "vitals"); assert.equal(doc.elements.length, 64); assert.equal(addFromTemplate(doc, "vitals"), null);
});
test("a group is individual or merged, nothing else; copy style leaves place and content alone", () => {
  const doc = normalizeV4(null); assert.ok(setGroupMode(doc, "alerts", "merged")); assert.equal(doc.groups.find((g) => g.id === "alerts").mode, "merged"); assert.ok(!setGroupMode(doc, "alerts", "both"));
  const a = addFromTemplate(doc, "hp-low"), b = addFromTemplate(doc, "mp-low"); a.parts.text.color = "#ff0000"; a.fx.glow.strength = 90;
  assert.ok(copyElementStyle(doc, a.id, b.id, ["parts", "fx"])); assert.equal(b.parts.text.color, "#ff0000"); assert.equal(b.fx.glow.strength, 90); assert.equal(b.parts.text.str, "Low MP"); assert.equal(b.place.dy, 4);
});

test("moving skips elements of the other tab", () => {
  const doc = { elements: [] }; addFromTemplate(doc, "hp-low"); addFromTemplate(doc, "vitals"); addFromTemplate(doc, "mp-low");
  assert.ok(moveElement(doc, "mp-low", -1));
  assert.deepEqual(doc.elements.map((e) => e.id), ["mp-low", "vitals", "hp-low"]);
});
