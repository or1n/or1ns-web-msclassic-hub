// A3: the hub finds a second msclassic.db so it can refuse to start.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { strayDatabases } from "./db.mjs";

test("finds a stray msclassic.db and ignores the real one and backups", () => {
  const root = mkdtempSync(join(tmpdir(), "stray-"));
  try {
    const real = join(root, "hub", "data", "msclassic.db");
    for (const d of ["hub/data", "old/data", "hub/data/backups"]) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(real, "");
    writeFileSync(join(root, "hub", "data", "backups", "msclassic.db"), "");
    assert.deepEqual(strayDatabases(root, real), []);
    writeFileSync(join(root, "old", "data", "msclassic.db"), "");
    assert.equal(strayDatabases(root, real).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
