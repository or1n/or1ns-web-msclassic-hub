import { test } from "node:test";
import assert from "node:assert/strict";
import { dataServable } from "./data-served.mjs";

test("pictures and game files are served, private files are not", () => {
  for (const ok of ["icons/skills/1.png", "sprites/hud/fonts/a.png", "game/items.json", "knowledge/x.json", "workbook/a.json"]) assert.equal(dataServable(ok), true, ok);
  for (const no of ["ext-tokens.json", "quarantine/a.json", "feedback-queue/a.json", "mwatch/recordings/1.png", "cash-portfolio-market/p.json", "icons/../ext-tokens.json", "icons" + String.fromCharCode(92) + ".." + String.fromCharCode(92) + "ext-tokens.json", "overlay.json"]) assert.equal(dataServable(no), false, no);
});
