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

import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, ALL_MIGRATIONS } from "./db.mjs";

const names = (db) => db.prepare("SELECT name FROM schema_migrations ORDER BY name").all().map((r) => r.name);

test("a fresh database records every migration by name", () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "schema-")), "t.db"));
  assert.deepEqual(names(db), ALL_MIGRATIONS.map((m) => m.name).sort());
  assert.equal(Number(db.prepare("PRAGMA user_version").get().user_version), ALL_MIGRATIONS.length);
  db.close();
});

test("a database from before the table (numbered by user_version only) is adopted, not redone", () => {
  const f = join(mkdtempSync(join(tmpdir(), "schema-")), "old.db");
  // build the old state: the numbered list fully applied, user_version 13 like the live database, no schema_migrations table
  const old = new DatabaseSync(f);
  for (const sql of MIGRATIONS) old.exec(sql);
  old.exec("PRAGMA user_version = 13");
  old.prepare("INSERT INTO items (id, name, updated_at) VALUES (1, 'Keep me', '2026-12-15')").run();
  old.close();
  const db = openDb(f);
  assert.equal(db.prepare("SELECT name FROM items WHERE id = 1").get().name, "Keep me", "data survives");
  assert.deepEqual(names(db), ALL_MIGRATIONS.map((m) => m.name).sort());
  db.close();
});

test("a database stopped half way through the old list finishes it", () => {
  const f = join(mkdtempSync(join(tmpdir(), "schema-")), "half.db");
  const old = new DatabaseSync(f);
  for (const sql of MIGRATIONS.slice(0, 7)) old.exec(sql);
  old.exec("PRAGMA user_version = 7");
  old.prepare("INSERT INTO items (id, name, updated_at) VALUES (1, 'Half', '2026-12-15')").run();
  old.close();
  const db = openDb(f);
  assert.equal(db.prepare("SELECT name FROM items WHERE id = 1").get().name, "Half");
  assert.deepEqual(names(db), ALL_MIGRATIONS.map((m) => m.name).sort());
  db.close();
});

test("price points: only exact duplicates collapse; a different value at the same time is kept", async () => {
  const { insertPricePoints, countExactPricePointDuplicates } = await import("./db.mjs");
  const db = openDb(join(mkdtempSync(join(tmpdir(), "schema-")), "t.db"));
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1, 'Hat', 'Other', 'x')").run();
  const at = "2026-01-01T00:00:00Z";
  insertPricePoints(db, { source: "s", capturedAt: at, points: [{ id: 1, usual: 5, listed: null }] });
  insertPricePoints(db, { source: "s", capturedAt: at, points: [{ id: 1, usual: 5, listed: null }] });
  insertPricePoints(db, { source: "s", capturedAt: at, points: [{ id: 1, usual: 6, listed: null }] });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM price_points").get().n, 2);
  assert.equal(countExactPricePointDuplicates(db), 0);
  db.exec("DROP INDEX price_points_values_unique");
  db.prepare("INSERT INTO price_points (item_id, source, usual, captured_at) VALUES (1, 's', 5, ?)").run(at);
  assert.equal(countExactPricePointDuplicates(db), 1);
  db.close();
});
