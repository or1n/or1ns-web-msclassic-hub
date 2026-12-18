// Backup export: a consistent snapshot with a manifest, secrets removed, and a verify that catches damage. Temp databases only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "node:sqlite";
import { buildExport, verifyExport, readManifest, exportStatus, recordVerify } from "./export.mjs";

const make = (dir) => {
  const db = new Database(join(dir, "live.db"));
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO items VALUES (1,'a'),(2,'b');");
  db.exec("CREATE TABLE ext_tokens (id INTEGER, token TEXT); INSERT INTO ext_tokens VALUES (1,'hunter2');");
  db.exec("CREATE TABLE devices (id INTEGER, name TEXT, api_key TEXT); INSERT INTO devices VALUES (1,'pc','sekrit');");
  db.exec("PRAGMA user_version = 21");
  return db;
};

test("export has a manifest, no secrets, and verifies", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exp-"));
  const db = make(dir);
  try {
    const out = join(dir, "exports");
    const { file, manifest, size } = await buildExport(db, out, { now: new Date(Date.UTC(2026, 0, 1)), hubVersion: "t" });
    assert.equal(manifest.schema_version, 21);
    assert.deepEqual(manifest.tables, { devices: 1, items: 2 });
    assert.ok(manifest.excluded.includes("ext_tokens") && manifest.excluded.includes("devices.api_key"));
    assert.equal(manifest.row_total, 3);
    assert.equal(readManifest(file).manifest.sha256, manifest.sha256);
    const raw = readFileSync(file);
    assert.equal(raw.length, size);
    assert.ok(!raw.includes("hunter2") && !raw.includes("sekrit"), "no secret reaches the file");
    const v = await verifyExport(file);
    assert.equal(v.ok, true, JSON.stringify(v));
    recordVerify(out, v);
    assert.equal(exportStatus(out).verify.ok, true);
    assert.equal(exportStatus(out).last.size, size);
    // damage one byte of the database part: verify must fail
    raw[raw.length - 5] ^= 0xff; writeFileSync(file, raw);
    const bad = await verifyExport(file);
    assert.equal(bad.ok, false);
    assert.equal(bad.checks.sha256, false);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("the cap refuses a large export and a non-export file does not verify", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exp-"));
  const db = make(dir);
  try {
    await assert.rejects(() => buildExport(db, join(dir, "e"), { max: 10 }), /over the cap/);
    writeFileSync(join(dir, "x.mscx"), "not an export\n");
    const v = await verifyExport(join(dir, "x.mscx"));
    assert.equal(v.ok, false); assert.ok(v.error);
    assert.equal(existsSync(join(dir, "e", "last.json")), false);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("only the newest two exports are kept", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exp-"));
  const db = make(dir);
  try {
    for (let i = 0; i < 3; i++) await buildExport(db, join(dir, "e"), { now: new Date(Date.UTC(2026, 0, 1, 0, 0, i)) });
    const { readdirSync } = await import("node:fs");
    assert.equal(readdirSync(join(dir, "e")).filter((n) => n.endsWith(".mscx")).length, 2);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
