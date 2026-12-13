// The hub refuses a SQLite engine with the WAL-reset bug (3.51.2 and older).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { versionAtLeast, MIN_SQLITE } from "./db.mjs";

test("version compare", () => {
  assert.equal(versionAtLeast("3.54.1", "3.51.3"), true);
  assert.equal(versionAtLeast("3.51.3", "3.51.3"), true);
  assert.equal(versionAtLeast("3.51.2", "3.51.3"), false);
  assert.equal(versionAtLeast("3.50.4", "3.51.3"), false);
  assert.equal(versionAtLeast("4.0", "3.51.3"), true);
});

test("this Node's SQLite is new enough", () => {
  const v = new DatabaseSync(":memory:").prepare("SELECT sqlite_version() AS v").get().v;
  assert.ok(versionAtLeast(v, MIN_SQLITE), `SQLite ${v} on Node ${process.version} is below ${MIN_SQLITE}`);
});
