import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// The Chrome extension has no browser test yet: these checks catch the mistakes that broke it before (a script the manifest names but is missing,
// a tab without a pane, a script that does not parse, host permissions that grew).
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "chrome-extensions", "msclassic-market");
const have = existsSync(join(dir, "manifest.json"));
const read = (f) => readFileSync(join(dir, f), "utf8");

test("extension: every script the manifest names exists and parses", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const files = new Set([m.background.service_worker, ...m.content_scripts.flatMap((c) => c.js)]);
  for (const f of files) { assert.ok(existsSync(join(dir, f)), `${f} is missing`); assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f); }
});
test("extension: host permissions stay on the sites the worker fetches and the local hub", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  const allowed = new Set(["https://cozy.markets/*", "https://meso.watch/*", "https://meowdb.com/*", "https://cdn.meowdb.com/*", "http://127.0.0.1:8770/*"]);
  for (const h of m.host_permissions) assert.ok(allowed.has(h), `new host permission ${h}: the owner decides (msclassic/AGENTS.md)`);
});
test("extension: every tab of SITE_LAYOUT has a pane and every pane a tab", { skip: !have }, () => {
  const src = read("panel.js"), core = read("core.js");
  const layout = /const SITE_LAYOUT = \[(.*?)\n  \];/s.exec(core)?.[1] || "";
  const tabs = new Set([...layout.matchAll(/tabs: \[(.*?)\], tools/gs)].flatMap((m) => [...m[1].matchAll(/\["(\w+)", "[^"]*"\]/g)].map((x) => x[1])));
  const panes = new Set([...src.matchAll(/data-pane="(\w+)"/g)].map((x) => x[1]));
  assert.ok(tabs.size >= 5, "SITE_LAYOUT tabs not found");
  for (const t of tabs) assert.ok(panes.has(t), `tab ${t} has no pane`);
  for (const p of panes) assert.ok(tabs.has(p), `pane ${p} has no tab`);
});
test("extension: the reader sites get the panel but never the job runner", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  for (const c of m.content_scripts.filter((x) => x.matches.some((u) => /kerning|g2g|nexon|classicrank/.test(u)))) assert.ok(!c.js.includes("jobs.js"), c.matches.join(","));
  assert.ok(m.content_scripts.some((c) => c.js.includes("panel.js") && c.matches.some((u) => /nexon/.test(u))), "nexon has no panel block");
});
test("extension: the panel and the job runner load at document_idle, after the readers", { skip: !have }, () => {
  const m = JSON.parse(read("manifest.json"));
  for (const c of m.content_scripts) if (c.js.includes("panel.js") || c.js.includes("jobs.js")) assert.equal(c.run_at, "document_idle", c.matches.join(","));
  assert.ok(m.content_scripts.some((c) => c.js.includes("panel.js") && c.js.includes("jobs.js")), "panel.js and jobs.js are listed");
});
