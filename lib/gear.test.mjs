import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { gearCategories, gearListings } from "./gear.mjs";

function fixture() {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "gear-")), "t.db"));
  const item = db.prepare("INSERT INTO items (id, name, category, site_sub, level, job, updated_at) VALUES (?, ?, 'Equip', ?, ?, ?, '2026-12-01')");
  item.run(1, "Cheap Claw", "Claw", 30, "Thief"); item.run(2, "Mage Wand", "Wand", 50, "Mage"); item.run(3, "Any Hat", "Hat", null, "Any");
  db.prepare("INSERT INTO items (id, name, category, site_sub, level, job, updated_at) VALUES (4, 'Reef Claw', 'Claw', 'Dagger', 30, 'Thief', '2026-12-01')").run();
  const scan = db.prepare("INSERT INTO scans (id, item_id, captured_at, window_label, raw_file, listing_count) VALUES (?, ?, ?, '24 hours', 'x', 0)");
  scan.run(10, 1, "2026-12-01T00:00:00.000Z"); scan.run(11, 1, "2026-12-10T00:00:00.000Z"); scan.run(12, 2, "2026-12-10T00:00:00.000Z"); scan.run(13, 3, "2026-11-01T00:00:00.000Z"); scan.run(14, 4, "2026-12-10T00:00:00.000Z");
  const l = db.prepare("INSERT INTO listings (scan_id, item_id, price, slots, stats_json, sold, listed_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  l.run(10, 1, 1, 0, "{}", 0, null);                                                    // an OLD scan: must be ignored
  l.run(11, 1, 5000, 2, '{"watk":12,"luk":2}', 0, "2026-12-09T00:00:00.000Z"); l.run(11, 1, 9000, 1, '{"watk":15}', 0, "2026-11-01T00:00:00.000Z"); l.run(11, 1, 100, 0, "{}", 1, null);   // the last one is sold
  l.run(14, 4, 0, 0, "{}", 0, null);                                                  // a Dagger (category Claw) with price 0: not a Claw, not a real price
  l.run(12, 2, 30000, 0, '{"matk":40}', 0, null); l.run(13, 3, 700, 7, "not json", 0, null);
  return db;
}

test("only the newest scan of each item, unsold, cheapest first, with parsed stats", () => {
  const db = fixture(); const { rows, total } = gearListings(db, { now: Date.parse("2026-12-14T00:00:00Z") });
  assert.equal(total, 4); assert.deepEqual(rows.map((r) => r.price), [700, 5000, 9000, 30000]);
  assert.deepEqual(rows[1].stats, { watk: 12, luk: 2 }); assert.deepEqual(rows[0].stats, {}, "unreadable stats become {}");
  db.close();
});

test("category, level cap, class, price cap, scan age and listing age", () => {
  const db = fixture(), now = Date.parse("2026-12-14T00:00:00Z"), q = (o) => gearListings(db, { ...o, now }).rows.map((r) => r.price);
  assert.deepEqual(q({ category: "claw" }), [5000, 9000], "the Dagger filed under Claw is not a Claw");
  assert.deepEqual(q({ maxLevel: 40 }), [700, 5000, 9000], "level 50 is out, no level stays");
  assert.deepEqual(q({ job: "Thief" }), [700, 5000, 9000], "a Thief item or any-class; not the Mage wand");
  assert.deepEqual(q({ maxPrice: 6000 }), [700, 5000]);
  assert.deepEqual(q({ scannedDays: 7 }), [5000, 9000, 30000], "the 1 Nov scan is too old");
  assert.deepEqual(q({ listedDays: 7 }), [700, 5000, 30000], "the 1 Nov listing is too old; listings without a date stay");
  const page = gearListings(db, { limit: 2, offset: 2, now }); assert.equal(page.rows.length, 2); assert.equal(page.total, 4);
  db.close();
});

test("categories with their item and listing counts", () => {
  const db = fixture(); const c = gearCategories(db);
  assert.deepEqual(c.find((x) => x.category === "Claw"), { category: "Claw", items: 1, listings: 2, newest: "2026-12-10T00:00:00.000Z" });
  assert.equal(c.length, 3); db.close();
});
