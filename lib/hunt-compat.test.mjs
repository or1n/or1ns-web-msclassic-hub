import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { huntOneStat } from "./hunt-compat.mjs";

test("/api/hunt on the shared engine keeps the row shape Sin Builder reads", () => {
  const dir = mkdtempSync(join(tmpdir(), "hc-")); const db = openDb(join(dir, "t.db"));
  try {
    db.prepare("INSERT INTO items (id, name, category, icon_url, usual, level, job, updated_at) VALUES (1, 'Dark Cleave', 'Claw', '/i.png', 900, 30, 'Thief', '2026-12-01'), (2, 'Plate', 'Top', NULL, 5, 30, 'Warrior', '2026-12-01')").run();
    db.prepare("INSERT INTO scans (id, item_id, window_label, captured_at, listing_count) VALUES (1, 1, '1 hour', '2026-12-02T00:00:00Z', 2), (2, 2, 'w', '2026-12-02', 1)").run();
    const L = db.prepare("INSERT INTO listings (id, scan_id, item_id, price, qty, slots, listed_at, channel, room, shop, stats_json) VALUES (?, ?, ?, ?, 1, ?, ?, 3, 4, 'Shop', ?)");
    L.run(1, 1, 1, 500, 7, new Date(Date.now() - 5 * 60000).toISOString(), '{"watk":34,"critRate":1,"slots":7}');
    L.run(2, 1, 1, 400, 2, new Date(Date.now() - 5 * 60000).toISOString(), '{"watk":40,"slots":2}');
    L.run(3, 2, 2, 100, 7, new Date().toISOString(), '{"watk":50}');
    const r = huntOneStat(db, { category: "Claw", stat: "watk", min: 30, job: "Thief", limit: 50 });
    assert.equal(r.matches, 2); assert.equal(r.scanned_items, 1); assert.deepEqual(r.rows.map((x) => x.price), [400, 500], "cheapest first");
    const x = r.rows[1]; assert.equal(x.value, 34); assert.equal(x.stat, "watk"); assert.equal(x.item_id, 1); assert.equal(x.icon_url, "/i.png"); assert.equal(x.sig.split("|").length, 4);
    assert.ok(x.minutes_ago >= 4 && x.minutes_ago <= 6); assert.deepEqual(x.stats, { watk: 34, critRate: 1, slots: 7 }, "plain numbers, as the app reads them");
    assert.deepEqual(huntOneStat(db, { category: "Claw", stat: "watk", min: 30, cleanOnly: true }).rows.map((y) => y.price), [500], "clean: the item's most slots");
    assert.equal(huntOneStat(db, { category: "Claw", stat: "watk", min: 30, minSlots: 5 }).matches, 1);
    assert.equal(huntOneStat(db, { category: "Claw", stat: "watk", min: 30, within: 1 }).matches, 0, "nothing listed in the last minute");
    const multi = huntOneStat(db, { category: "Claw", rules: [{ stat: "watk", op: ">=", min: 30 }, { stat: "critRate", op: ">=", min: 1 }], match: "all" });
    assert.deepEqual(multi.rows.map((y) => y.price), [500], "two rules, all of them"); assert.equal(multi.stat, "watk"); assert.equal(multi.rules.length, 2);
    assert.deepEqual(huntOneStat(db, { category: "Claw", rules: [{ stat: "watk", op: ">=", min: 99 }, { stat: "critRate", op: ">=", min: 1 }], match: "any" }).rows.map((y) => y.price), [500], "two rules, any of them");
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
