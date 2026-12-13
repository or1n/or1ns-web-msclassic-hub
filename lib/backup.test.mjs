// B5: snapshots are complete, old ones are pruned, hand-made backups stay, and a restore is checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "node:sqlite";
import { snapshot, autoSnapshots, checkRestore, snapshotDue } from "./backup.mjs";

test("snapshot, prune and restore check", () => {
  const dir = mkdtempSync(join(tmpdir(), "backup-"));
  let db;
  try {
    db = new Database(join(dir, "live.db"));
    db.exec("CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (1), (2), (3);");
    const manual = join(dir, "msclassic-before-sort.db"); writeFileSync(manual, "");
    for (let i = 0; i < 4; i++) snapshot(db, dir, { keep: 2, now: new Date(Date.UTC(2026, 0, 1, 0, 0, i)) });
    assert.deepEqual(autoSnapshots(dir).map((s) => s.file.slice(-10)), ["000003.db", "000002.db"].map((x) => x.padStart(10, "-")));
    assert.ok(existsSync(manual), "hand-made backups are never pruned");
    assert.equal(snapshotDue(dir), false);
    const r = checkRestore(autoSnapshots(dir)[0].file);
    assert.equal(r.ok, true);
    assert.equal(r.integrity, "ok");
    assert.equal(r.rows.t, 3);
  } finally { try { db?.close(); } catch {} rmSync(dir, { recursive: true, force: true }); }
});
