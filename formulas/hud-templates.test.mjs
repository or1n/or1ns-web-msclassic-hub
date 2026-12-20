import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { checkTemplates } from "./hud-templates.mjs";

test("the HUD template set is complete and every size matches OVERLAY-TRACKERS section 3", () => {
  assert.deepEqual(checkTemplates(fileURLToPath(new URL("../", import.meta.url))), []);
});
