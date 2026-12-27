import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { huntStats, parseRules } from "./hunt-stats.mjs";

test("rules text: stat:min pairs, bad ones dropped", () => {
  assert.deepEqual(parseRules("luk:5,dex>=3,bad stat:1,watk,crit<=2,luk=7,wdef>40,slots!=0"), [{ stat: "luk", op: ">=", min: 5 }, { stat: "dex", op: ">=", min: 3 }, { stat: "watk", op: ">=", min: 1 }, { stat: "crit", op: "<=", min: 2 }, { stat: "luk", op: "=", min: 7 }, { stat: "wdef", op: ">", min: 40 }, { stat: "slots", op: "!=", min: 0 }]);
  assert.deepEqual(parseRules(""), []);
});
test("hunt: all or any of the stats, class, level, slots, clean, newest scan only, gone listings left out, cheapest first", () => {
  const dir = mkdtempSync(join(tmpdir(), "hs-")); const db = openDb(join(dir, "t.db"));
  try {
    const it = db.prepare("INSERT INTO items (id, name, category, site_category, site_sub, level, job, updated_at) VALUES (?, ?, 'Other', 'Equip', ?, ?, ?, '2026-12-01')");
    it.run(1, "Green China", "Top", 50, "Thief"); it.run(2, "Heavy Plate", "Top", 50, "Warrior"); it.run(3, "Old Hat", "Hat", 10, null);
    const sc = db.prepare("INSERT INTO scans (id, item_id, window_label, captured_at, listing_count) VALUES (?, ?, 'w', ?, 1)");
    sc.run(1, 1, "2026-12-01"); sc.run(2, 1, "2026-12-02"); sc.run(3, 2, "2026-12-02"); sc.run(4, 3, "2026-12-02");
    const L = db.prepare("INSERT INTO listings (id, scan_id, item_id, price, slots, listed_at, channel, room, stats_json) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)");
    L.run(1, 1, 1, 10, 7, "2026-12-01T00:00:00Z", '{"luk":9}');                      // an older scan of item 1: never shown
    L.run(2, 2, 1, 300, 7, "2026-12-02T00:00:00Z", '{"luk":5,"dex":4,"wdef":60}');
    L.run(3, 2, 1, 200, 5, "2026-12-02T01:00:00Z", '{"luk":6}');
    L.run(4, 2, 1, 100, 7, "2026-12-02T02:00:00Z", '{"luk":2,"dex":9}');
    L.run(5, 3, 2, 50, 7, "2026-12-02T03:00:00Z", '{"luk":9}');                      // a Warrior item
    L.run(6, 4, 3, 40, 3, "2026-12-02T04:00:00Z", '{"luk":7}');                      // a hat of another sub-category
    db.prepare("INSERT INTO listing_flags (item_id, sig, price, reason, flagged_at) VALUES (1, '200|2026-12-02T01:00:00Z|1|1', 200, 'gone', '2026-12-02')").run();
    const ids = (r) => r.rows.map((x) => x.id);
    let r = huntStats(db, { rules: [{ stat: "luk", min: 5 }], cat: "Equip", sub: "Top", job: "Thief", sort: "price" });
    assert.deepEqual(ids(r), [2], "listing 3 is marked gone, 1 is an old scan, 5 is a Warrior item, 4 has too little LUK");
    assert.equal(r.rows[0].stats.luk.value, 5); assert.equal(r.rows[0].stats.wdef.value, 60, "every notable stat of the listing comes with it");
    r = huntStats(db, { rules: [{ stat: "luk", min: 5 }, { stat: "dex", min: 4 }], match: "all", cat: "Equip", sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [2]);
    r = huntStats(db, { rules: [{ stat: "luk", min: 5 }, { stat: "dex", min: 4 }], match: "any", cat: "Equip", sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [4, 2], "any: LUK 5+ or DEX 4+, cheapest first");
    r = huntStats(db, { rules: [{ stat: "dex", min: 4 }], match: "any", sub: "Top", job: "Thief", clean: true }); assert.deepEqual(ids(r), [4, 2]);
    r = huntStats(db, { rules: [{ stat: "luk", min: 1 }], sub: "Top", job: "Thief", minSlots: 6 }); assert.deepEqual(ids(r), [4, 2]);
    r = huntStats(db, { rules: [{ stat: "luk", min: 1 }], sub: "Top", job: "Thief,Warrior", sort: "stat" }); assert.deepEqual(ids(r), [5, 2, 4], "stat total, then price");
    r = huntStats(db, { rules: [{ stat: "luk", min: 1 }], lvMin: 40, name: "china" }); assert.deepEqual(ids(r), [4, 2], "level 40+ and the name part");
    r = huntStats(db, { rules: [{ stat: "luk", min: 1 }], lvMax: 20 }); assert.deepEqual(ids(r), [6]);
    r = huntStats(db, { rules: [{ stat: "luk", op: "<=", min: 2 }], sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [4], "at most 2 LUK");
    r = huntStats(db, { rules: [{ stat: "luk", op: "=", min: 5 }], sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [2], "exactly 5 LUK");
    r = huntStats(db, { rules: [{ stat: "luk", op: ">", min: 5 }], sub: "Top", job: "Thief,Warrior" }); assert.deepEqual(ids(r), [5], "more than 5 LUK");
    r = huntStats(db, { rules: [{ stat: "luk", op: "!=", min: 5 }], sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [4], "not 5 LUK (listing 2 has 5; 3 is gone)");
    r = huntStats(db, { rules: [{ stat: "dex", op: "!=", min: 9 }], sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [2], "a listing without the stat satisfies not-equal, 4 has DEX 9");
    r = huntStats(db, { rules: [{ stat: "slots", op: ">=", min: 7 }, { stat: "luk", min: 1 }], sub: "Top", job: "Thief" }); assert.deepEqual(ids(r), [4, 2], "slots is the listing's own number");
    r = huntStats(db, { rules: [{ stat: "level", op: "<=", min: 20 }], match: "all" }); assert.deepEqual(ids(r), [6], "level is the item's");
    assert.equal(huntStats(db, { rules: [{ stat: "luk", min: 99 }] }).matches, 0);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("hunt per point: the cheapest price for each point is found beyond the price limit", () => {
  const dir = mkdtempSync(join(tmpdir(), "hs-")); const db = openDb(join(dir, "t.db"));
  try {
    db.prepare("INSERT INTO items (id, name, category, site_category, updated_at) VALUES (1, 'Glove', 'Other', 'Equip', '2026-12-01')").run();
    db.prepare("INSERT INTO scans (id, item_id, window_label, captured_at, listing_count) VALUES (1, 1, 'w', '2026-12-02', 3)").run();
    const L = db.prepare("INSERT INTO listings (id, scan_id, item_id, price, slots, listed_at, channel, room, stats_json) VALUES (?, 1, 1, ?, 5, '2026-12-02T00:00:00Z', 1, 1, ?)");
    L.run(1, 100, '{"watk":1}');    // 100 a point
    L.run(2, 150, '{"watk":1}');    // 150 a point
    L.run(3, 500, '{"watk":10}');   // 50 a point, but the dearest
    const r = huntStats(db, { rules: [{ stat: "watk", min: 1 }], sort: "pp", per: "watk", limit: 2 });
    assert.deepEqual(r.rows.map((x) => x.id), [3, 1]);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
