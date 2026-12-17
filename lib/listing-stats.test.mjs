import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { notableStats, rangesOf, syncListingStats } from "./listing-stats.mjs";

test("notable stats: only the stats worth asking about, numbers, not zero", () => {
  assert.deepEqual(notableStats('{"slots":2,"watk":32,"luk":0,"critRate":1,"junk":"x","st":3,"dex":"5"}'), { watk: 32, critRate: 1 });
  assert.deepEqual(notableStats("not json"), {}); assert.deepEqual(notableStats(null), {});
});
test("the item's range comes from the game files' own stat names, in the sites' names", () => {
  const r = rangesOf(JSON.stringify({ incPDD: { base: 56, min: 50, max: 62 }, incDEX: { base: 5, min: 4, max: 6 }, incCRT: { base: 1, min: 1, max: 2 }, incLEV: { base: 1, min: 1, max: 1 }, incPAD: { base: 'x' } }));
  assert.deepEqual(r, { wdef: { base: 56, lo: 50, hi: 62 }, dex: { base: 5, lo: 4, hi: 6 }, critRate: { base: 1, lo: 1, hi: 2 } });
  assert.deepEqual(rangesOf("nope"), {});
});
test("listings and sales are filed once with their range; new rows later; nothing twice", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-")); const db = openDb(join(dir, "t.db"));
  try {
    db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT, kind TEXT, cash INTEGER, stat_range_json TEXT, json TEXT NOT NULL)");
    db.prepare("INSERT INTO game_items (game_id, name, kind, cash, stat_range_json, json) VALUES (1040076, 'Green China', 'Eqp', 0, ?, '{}')").run(JSON.stringify({ incPDD: { base: 56, min: 50, max: 62 }, incDEX: { base: 5, min: 4, max: 6 } }));
    db.prepare("INSERT INTO items (id, name, category, game_id, updated_at) VALUES (1, 'Green China', 'Top', 1040076, '2026-12-01'), (2, 'No Game Item', 'Top', NULL, '2026-12-01')").run();
    db.prepare("INSERT INTO scans (id, item_id, window_label, captured_at, listing_count) VALUES (1, 1, 'w', '2026-12-01', 3)").run();
    const L = db.prepare("INSERT INTO listings (scan_id, item_id, price, slots, stats_json) VALUES (1, ?, ?, 7, ?)");
    L.run(1, 100, '{"wdef":60,"dex":6,"slots":7}'); L.run(2, 200, '{"watk":30}'); L.run(1, 300, null);
    db.prepare("INSERT INTO sales (item_id, sold_at, price, captured_at, sig, stats_json) VALUES (1, '2026-12-01', 150, '2026-12-01', 's1', '{\"wdef\":50}')").run();
    const r = syncListingStats(db); assert.equal(r.rows, 4);
    const got = db.prepare("SELECT source, stat, value, base, lo, hi FROM listing_stats ORDER BY source, ref_id, stat").all().map((x) => `${x.source}:${x.stat}=${x.value} [${x.lo}..${x.hi}]`);
    assert.deepEqual(got, ["listing:dex=6 [4..6]", "listing:wdef=60 [50..62]", "listing:watk=30 [null..null]", "sale:wdef=50 [50..62]"]);
    assert.equal(syncListingStats(db).scanned, 0, "nothing new: nothing read");
    db.prepare("INSERT INTO listings (scan_id, item_id, price, stats_json) VALUES (1, 1, 400, '{\"wdef\":62}')").run();
    assert.equal(syncListingStats(db).rows, 1); assert.equal(db.prepare("SELECT COUNT(*) c FROM listing_stats").get().c, 5);
    assert.equal(syncListingStats(db, { batch: 1, maxBatches: 1 }).scanned, 0, "the watermark holds across batch sizes");
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
