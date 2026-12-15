import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootJobDue, bootJobDone } from "./boot-jobs.mjs";

test("a boot job is due when new, when the version changes, and after the gap", () => {
  const f = join(mkdtempSync(join(tmpdir(), "boot-")), "m.json");
  const o = { version: "1.0.1", gapMs: 1000, force: false };
  assert.equal(bootJobDue(f, "relink", { ...o, now: 0 }), true, "never run");
  bootJobDone(f, "relink", { version: "1.0.1", now: 0 });
  assert.equal(bootJobDue(f, "relink", { ...o, now: 500 }), false, "just ran");
  assert.equal(bootJobDue(f, "relink", { ...o, now: 5000 }), true, "gap passed");
  assert.equal(bootJobDue(f, "relink", { ...o, version: "1.0.2", now: 500 }), true, "new version");
  assert.equal(bootJobDue(f, "relink", { ...o, force: true, now: 500 }), true, "forced");
  assert.equal(bootJobDue(f, "other", { ...o, now: 500 }), true, "another job is separate");
});
