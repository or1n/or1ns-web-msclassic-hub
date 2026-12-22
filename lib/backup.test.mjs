// B5: snapshots are complete, old ones are pruned, hand-made backups stay, and a restore is checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "node:sqlite";
import { snapshot, autoSnapshots, checkRestore, snapshotDue, recordRestoreCheck, restoreProof, planRetention, applyRetention, migrationBackups, migrationBackup, vacuumCopy, KEEP, KEEP_MIGRATIONS } from "./backup.mjs";
import { readdirSync } from "node:fs";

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

test("a recorded restore check is a proof for 7 days, a failed or old one is not", () => {
  const dir = mkdtempSync(join(tmpdir(), "proof-"));
  try {
    const db = new Database(join(dir, "live.db")); db.exec("CREATE TABLE t (a INTEGER); INSERT INTO t VALUES (1)");
    const snap = snapshot(db, join(dir, "backups")); db.close();
    const out = join(dir, "logs", "restore-check.json");
    assert.equal(restoreProof(out).ok, false, "no proof yet");
    assert.equal(recordRestoreCheck(snap, out).ok, true);
    assert.equal(restoreProof(out).ok, true);
    assert.equal(restoreProof(out, Date.now() + 8 * 86400e3).ok, false, "older than 7 days");
    assert.equal(recordRestoreCheck(join(dir, "missing.db"), out).ok, false);
    assert.equal(restoreProof(out).ok, false, "a failed check is no proof");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("retention: newest 3 auto snapshots and the backups of the last 3 migrations; nothing else is ever touched", () => {
  assert.equal(KEEP, 3); assert.equal(KEEP_MIGRATIONS, 3);
  const dir = mkdtempSync(join(tmpdir(), "retain-"));
  try {
    const mk = (n) => writeFileSync(join(dir, n), "x");
    const autos = ["auto-20260101-000001.db", "auto-20260102-000001.db", "auto-20260103-000001.db", "auto-20260104-000001.db", "auto-20260105-000001.db"];
    const migs = ["before-m24-item-identity-20260101-000000.db", "before-m25-job-queue-20260101-000000.db", "before-m26-rename-20260101-000000.db", "before-m27-chart-20260101-000000.db", "before-m27-chart-20260102-000000.db", "before-m28-mwatch-20260101-000000.db"];
    const others = ["msclassic.db", "msclassic.db-wal", "msclassic-before-sort.db", "notes.txt", "auto-latest.db", "before-sort-20260101-000000.db", "auto-20260101-000001.db.bak"];
    for (const n of [...autos, ...migs, ...others]) mk(n);
    mkdirSync(join(dir, "pre-cleanup")); writeFileSync(join(dir, "pre-cleanup", "auto-20250101-000000.db"), "x");
    assert.deepEqual(migrationBackups(dir).map((m) => m.migration), ["m28-mwatch", "m27-chart", "m27-chart", "m26-rename", "m25-job-queue", "m24-item-identity"]);
    const plan = planRetention(dir);
    const names = (l) => l.map((f) => f.split(/[\\/]/).pop()).sort();
    assert.deepEqual(names(plan.remove), [autos[0], autos[1], migs[0], migs[1]].sort(), "a dry run lists what would go");
    assert.equal(readdirSync(dir).length, autos.length + migs.length + others.length + 1, "a dry run removes nothing");
    const logs = [];
    const r = applyRetention(dir, { dryRun: true, log: (m) => logs.push(m) });
    assert.equal(r.removed.length, 0); assert.equal(logs.length, 4);
    const done = applyRetention(dir, { log: (m) => logs.push(m) });
    assert.equal(done.removed.length, 4);
    const left = readdirSync(dir);
    for (const n of [...others, "pre-cleanup", ...autos.slice(2), ...migs.slice(2)]) assert.ok(left.includes(n), n + " must stay");
    for (const n of [autos[0], autos[1], migs[0], migs[1]]) assert.ok(!left.includes(n), n + " must go");
    assert.ok(existsSync(join(dir, "pre-cleanup", "auto-20250101-000000.db")), "sub folders are not touched");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("VACUUM INTO copies are integrity-checked, logged, and pruned by the policy", () => {
  const dir = mkdtempSync(join(tmpdir(), "vcopy-"));
  const db = new Database(join(dir, "live.db"));
  try {
    db.exec("CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (1), (2);");
    const logs = [];
    const r = vacuumCopy(db, join(dir, "copy.db"), { log: (m) => logs.push(m) });
    assert.ok(r.bytes > 0 && r.ms >= 0); assert.match(logs[0], /copy\.db .* MB in \d+ ms, integrity ok/);
    assert.throws(() => vacuumCopy(db, join(dir, "copy.db"), { log() {} }), /output file already exists|already exists/i, "VACUUM INTO never overwrites");
    const bdir = join(dir, "backups");
    for (let i = 1; i <= 4; i++) migrationBackup(db, bdir, "m" + (30 + i) + "-x", { now: new Date(Date.UTC(2026, 0, 1, 0, 0, i)), log() {} });
    assert.deepEqual(migrationBackups(bdir).map((m) => m.migration), ["m34-x", "m33-x", "m32-x"], "only the last 3 migrations keep a backup");
    assert.equal(checkRestore(migrationBackups(bdir)[0].file).rows.t, 2);
  } finally { try { db.close(); } catch {} rmSync(dir, { recursive: true, force: true }); }
});

test("scripts/test-restore.mjs passes on an intact copy and fails on a damaged one (the check runs it on temp fixtures only)", async () => {
  const { execFileSync, spawnSync } = await import("node:child_process");
  const script = new URL("../scripts/test-restore.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const dir = mkdtempSync(join(tmpdir(), "restore-script-"));
  try {
    const db = new Database(join(dir, "live.db")); db.exec("CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (1)");
    const good = snapshot(db, join(dir, "backups"), { log() {} }); db.close();
    const out = join(dir, "r.json");
    const text = execFileSync(process.execPath, [script, good, "--out", out], { encoding: "utf8" });
    assert.match(text, /^ok: integrity ok/m);
    assert.equal(restoreProof(out).ok, true);
    const bad = join(dir, "bad.db"); writeFileSync(bad, "this is not a database file at all, just text".repeat(50));
    const r = spawnSync(process.execPath, [script, bad, "--out", join(dir, "r2.json")], { encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.equal(restoreProof(join(dir, "r2.json")).ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
