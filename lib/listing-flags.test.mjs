import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { flagListing, restoreListing, listFlags, notFlaggedSql, sigOf, REASONS } from "./listing-flags.mjs";
import { huntStats } from "./hunt-stats.mjs";

test("a flagged listing is left out of every query that uses the shared fragment, comes back on restore, and the reason is one of the known ones", () => {
  const dir = mkdtempSync(join(tmpdir(), "lf-")); const db = openDb(join(dir, "t.db"));
  try {
    db.prepare("INSERT INTO items (id, name, category, site_category, site_sub, updated_at) VALUES (1, 'Green China', 'Top', 'Equip', 'Top', '2026-12-01')").run();
    db.prepare("INSERT INTO scans (id, item_id, window_label, captured_at, listing_count) VALUES (1, 1, 'w', '2026-12-01', 2)").run();
    const L = db.prepare("INSERT INTO listings (id, scan_id, item_id, price, slots, listed_at, channel, room, stats_json) VALUES (?, 1, 1, ?, 7, '2026-12-01T00:00:00Z', 1, 2, '{\"luk\":5}')");
    L.run(1, 100); L.run(2, 200);
    const left = () => db.prepare(`SELECT l.id FROM listings l WHERE l.scan_id = 1 AND ${notFlaggedSql("l")} ORDER BY l.id`).all().map((r) => r.id);
    assert.deepEqual(left(), [1, 2]);
    const sig = sigOf({ price: 100, listed_at: "2026-12-01T00:00:00Z", channel: 1, room: 2 });
    assert.equal(flagListing(db, { item_id: 1, sig, price: 100, reason: "sold" }), "sold");
    assert.deepEqual(left(), [2]);
    assert.deepEqual(huntStats(db, { rules: [{ stat: "luk", min: 1 }] }).rows.map((r) => r.id), [2], "the hunt leaves it out too");
    assert.equal(listFlags(db)[0].name, "Green China"); assert.equal(listFlags(db, { item_id: 1 })[0].reason, "sold");
    assert.equal(flagListing(db, { item_id: 1, sig, reason: "nonsense" }), "unavailable", "an unknown reason becomes a plain 'unavailable'");
    assert.equal(restoreListing(db, 1, sig), true); assert.deepEqual(left(), [1, 2]); assert.equal(restoreListing(db, 1, sig), false);
    assert.ok(REASONS.includes("hidden"));
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
