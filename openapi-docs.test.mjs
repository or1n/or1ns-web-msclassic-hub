// The generated API docs list every route table the hub dispatches (hotkeys and the training-session routes were once missing).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "../../../scripts/gen-api.mjs";

test("docs/openapi.json lists /api/hotkeys and the session routes, and is current", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../docs/openapi.json", import.meta.url), "utf8"));
  for (const p of ["/api/hotkeys", "/api/sessions/start", "/api/sessions/stop", "/api/sessions", "/api/alerts/hpmp", "/api/items/search"]) assert.ok(doc.paths[p], p);
  assert.deepEqual(Object.keys(JSON.parse(build().json).paths).sort(), Object.keys(doc.paths).sort(), "run node scripts/gen-api.mjs");
});

test("the hotkey and session tables that routes-api.mjs dispatches are in the generator", () => {
  const src = readFileSync(new URL("./routes-api.mjs", import.meta.url), "utf8"), gen = readFileSync(new URL("../../../scripts/gen-api.mjs", import.meta.url), "utf8");
  for (const m of src.matchAll(/await ((?:hotkey|session)Routes)\.dispatch/g)) assert.ok(new RegExp(`\\b${m[1]}\\b`).test(gen), `${m[1]} is missing from scripts/gen-api.mjs`);
});
