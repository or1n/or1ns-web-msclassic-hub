import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { createDbWorkerPool } from "../../../../shared/node/db-worker.mjs";
import { inflationJob, calibrationJob } from "./market-jobs.mjs";
import { buildInflation } from "./market-inflation.mjs";

// golden: the worker answer equals the inline answer on a temp database (never the live one)
test("inflation and calibration jobs give the same JSON in a worker as inline", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mj-"));
  const db = openDb(join(dir, "t.db"));
  try {
    const ins = db.prepare("INSERT INTO items (id, name, category, site_category, updated_at) VALUES (?, ?, 'Other', 'Scroll', '2026-01-01')");
    const dp = db.prepare("INSERT INTO daily_prices (item_id, day, source, median, n, captured_at) VALUES (?, ?, 'meowdb', ?, 1, '2026-01-01')");
    for (let id = 1; id <= 12; id++) { ins.run(id, `Item ${id}`); for (let d = 1; d <= 20; d++) dp.run(id, `2026-01-${String(d).padStart(2, "0")}`, 1000 + id * 10 + d * 3); }
    const pool = createDbWorkerPool({ max: 2 });
    const url = new URL("./market-jobs.mjs", import.meta.url);
    const file = db.location();
    for (const [fn, inline, args] of [["inflationJob", inflationJob(db, dir), [dir]], ["calibrationJob", calibrationJob(db), []]]) {
      const viaWorker = await pool.run({ file, module: url, fn, args });
      const same = (v) => JSON.stringify({ ...v, updated: 0, updated_at: 0 });
      assert.equal(same(viaWorker), same(inline), fn);
    }
    assert.ok(!inflationJob(db, dir).error, "fixture must produce a real report");
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a (Test) item keeps its stored name and gets a label to show", () => {
  const dir = mkdtempSync(join(tmpdir(), "mj-"));
  const db = openDb(join(dir, "t.db"));
  try {
    const ins = db.prepare("INSERT INTO items (id, name, category, site_category, updated_at) VALUES (?, ?, 'Other', 'Scroll', '2026-01-01')");
    const dp = db.prepare("INSERT INTO daily_prices (item_id, day, source, median, n, captured_at) VALUES (?, ?, 'meowdb', ?, 1, '2026-01-01')");
    ins.run(1, "Made-up Hat (Test)"); ins.run(2, "Plain Hat");
    for (const id of [1, 2]) for (let d = 1; d <= 20; d++) dp.run(id, `2026-01-${String(d).padStart(2, "0")}`, 1000 + d * 3);
    const by = new Map(buildInflation(db, dir).items.map((x) => [x.id, x]));
    assert.equal(by.get(1).name, "Made-up Hat (Test)"); assert.equal(by.get(1).label, "Made-up Hat"); assert.equal(by.get(2).label, undefined);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
