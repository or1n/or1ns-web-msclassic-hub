// The hub refuses a SQLite engine with the WAL-reset bug (3.51.2 and older).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Database } from "node:sqlite";
import { versionAtLeast, MIN_SQLITE } from "./db.mjs";

test("version compare", () => {
  assert.equal(versionAtLeast("3.54.1", "3.51.3"), true);
  assert.equal(versionAtLeast("3.51.3", "3.51.3"), true);
  assert.equal(versionAtLeast("3.51.2", "3.51.3"), false);
  assert.equal(versionAtLeast("3.50.4", "3.51.3"), false);
  assert.equal(versionAtLeast("4.0", "3.51.3"), true);
});

test("this Node's SQLite is new enough", () => {
  const v = new Database(":memory:").prepare("SELECT sqlite_version() AS v").get().v;
  assert.ok(versionAtLeast(v, MIN_SQLITE), `SQLite ${v} on Node ${process.version} is below ${MIN_SQLITE}`);
});

test("every connection gets the A2 settings", async () => {
  const { applyPragmas } = await import("./db.mjs");
  const db = applyPragmas(new Database(":memory:"));
  const get = (k) => Object.values(db.prepare(`PRAGMA ${k}`).get())[0];
  assert.equal(get("synchronous"), 1);
  assert.equal(get("foreign_keys"), 1);
  assert.equal(get("trusted_schema"), 0);
  assert.equal(get("temp_store"), 2);
  assert.equal(get("busy_timeout"), 5000);
  assert.equal(get("wal_autocheckpoint"), 1000);
});
