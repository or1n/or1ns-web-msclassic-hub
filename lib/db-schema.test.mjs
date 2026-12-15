import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { schemaSnapshot } from "./db-schema.mjs";

const SNAP = new URL("./schema.snapshot.txt", import.meta.url);

test("a fresh database has exactly the schema in schema.snapshot.txt", () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "schema-")), "t.db"));
  const now = schemaSnapshot(db);
  db.close();
  if (process.env.UPDATE_SNAPSHOT === "1" || !existsSync(SNAP)) writeFileSync(SNAP, now);
  assert.equal(now, readFileSync(SNAP, "utf8"), "schema changed: if intended, run with UPDATE_SNAPSHOT=1 and commit the new snapshot together with its migration");
});

test("opening twice changes nothing (migrations and the idempotent block are repeatable)", () => {
  const f = join(mkdtempSync(join(tmpdir(), "schema-")), "t.db");
  const a = openDb(f); const s1 = schemaSnapshot(a); a.close();
  const b = openDb(f); const s2 = schemaSnapshot(b); b.close();
  assert.equal(s2, s1);
});
