import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutInfo } from "./overlay-info.mjs";
import { layoutBuffsRow, timeCells } from "./overlay-buffs-row.mjs";
import { gameBarMetrics } from "./overlay-bar.mjs";

test("layoutInfo: rows stack at 12 k inside a 2 k margin; label left, value right", () => {
  const L = layoutInfo(3, 200, 2);
  assert.equal(L.h, 3 * 24 + 8); assert.equal(L.rows[1].y, 4 + 24); assert.equal(L.labelX, 10); assert.equal(L.valueRight, 200 - 10); assert.equal(L.fontPx, 18);
  assert.equal(layoutInfo(0, 100, 1).h, 4);
});
test("layoutBuffsRow: wraps by width, panel margin inside the box", () => {
  const L = layoutBuffsRow(5, 8 + 3 * 32 + 2 * 4 + 1, 32);   // gap 4, pad 4: room for 3 per row
  assert.equal(L.per, 3); assert.equal(L.slots[3].y, 4 + 36); assert.equal(L.slots[2].x, 4 + 2 * 36); assert.equal(L.h, 2 * 32 + 4 + 8);
  assert.equal(layoutBuffsRow(0, 100, 32).slots.length, 0);
});
test("timeCells: seconds 5..59 yellow, 4..1 never, minutes white, outline never overlaps the digit", () => {
  const data = JSON.parse(readFileSync(new URL("../data/game/countdown-digits.json", import.meta.url), "utf8"));
  assert.equal(timeCells(3, data), null); assert.equal(timeCells(Number.NaN, data), null);
  const s = timeCells(30, data), m = timeCells(125, data);
  assert.equal(s.kind, "sec"); assert.equal(m.kind, "min"); assert.deepEqual(m.cells, data.minutes["2"]);
  assert.ok(s.outline.length > 0 && !s.outline.some((c) => s.cells.includes(c)));
});
test("gameBarMetrics: whole-number scale, panel margin inside the box (content 34 k)", () => {
  assert.deepEqual(gameBarMetrics(34), { k: 1, pad: 2 }); assert.deepEqual(gameBarMetrics(68), { k: 2, pad: 4 }); assert.equal(gameBarMetrics(5).k, 1);
});
