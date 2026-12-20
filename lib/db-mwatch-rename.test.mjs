import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";

const has = (db, n) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(n);

test("m26 renames watch_map_time to mwatch_map_time, keeps the rows, backs up first, and is repeatable", () => {
  const dir = mkdtempSync(join(tmpdir(), "mwren-")), f = join(dir, "t.db");
  const a = openDb(f);
  assert.ok(has(a, "mwatch_map_time") && !has(a, "watch_map_time"), "a fresh database has only the new name");
  // put the database back into its pre-m26 state: old table name, one row, m26 not recorded
  a.exec("ALTER TABLE mwatch_map_time RENAME TO watch_map_time");
  a.prepare("INSERT INTO watch_map_time (profile, map_id, day, seconds) VALUES ('p', 100000000, '2026-12-01', 42)").run();
  a.prepare("DELETE FROM schema_migrations WHERE name = 'm26-rename-mwatch-map-time'").run();
  a.close();
  const b = openDb(f);
  assert.ok(has(b, "mwatch_map_time") && !has(b, "watch_map_time"));
  assert.equal(b.prepare("SELECT seconds FROM mwatch_map_time WHERE profile = 'p'").get().seconds, 42);
  assert.ok(readdirSync(join(dir, "backups")).some((n) => n.includes("m26")), "a VACUUM INTO copy was taken before the rename");
  b.close();
  const c = openDb(f);   // again: nothing to do
  assert.equal(c.prepare("SELECT COUNT(*) AS n FROM mwatch_map_time").get().n, 1);
  c.close();
});
