import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./db.mjs";
import { snapshotToday, backfillPlan, fileHistory, portfolioValue, itemDays, toRanges, RELEASE_DAY } from "./nx-ledger.mjs";

const NOW = Date.parse("2026-10-10T12:00:00Z");
function mk() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, category TEXT, usual INTEGER, game_id INTEGER)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m23-nx-ledger-days")) db.exec(m.sql);
  db.prepare("INSERT INTO items VALUES (1,'Pink Bean Hat','Cash',1000,111),(2,'Red Scarf','Cash',500,222),(3,'Sword','Equip',900,333),(4,'No Price','Cash',NULL,444)").run();
  return db;
}

test("the daily snapshot stores each Cash item with a price once a day and never twice", () => {
  const db = mk();
  assert.deepEqual(snapshotToday(db, NOW), { day: "2026-10-10", added: 2 });
  db.prepare("UPDATE items SET usual = 2000 WHERE id = 1").run();
  assert.equal(snapshotToday(db, NOW + 3600e3).added, 0);
  assert.equal(db.prepare("SELECT price FROM nx_ledger_days WHERE item_id = 1").get().price, 1000);
  assert.equal(snapshotToday(db, NOW + 86400e3).added, 2);
});

test("the plan lists only days with no row, never today", () => {
  const db = mk();
  const full = backfillPlan(db, { now: NOW });
  assert.equal(full.items.length, 2);
  assert.deepEqual(full.items[0].need, [["2026-10-06", "2026-10-09"]]);
  fileHistory(db, { item: 1, days: [{ day: "2026-10-07", price: 900 }, { day: "2026-10-08", price: 950 }] }, NOW);
  const p = backfillPlan(db, { now: NOW }).items.find((x) => x.id === 1);
  assert.deepEqual(p.need, [["2026-10-09", "2026-10-09"]], "days before the first day the site itself returned are not asked for again");
  assert.equal(p.stored, 2);
});

test("a day the site never held is not fetched again, but a row from the hub's own snapshot does not set that floor", () => {
  const db = mk();
  db.prepare("INSERT INTO nx_ledger_days (item_id, day, price, source, captured_at) VALUES (2, '2026-10-08', 500, 'hub', 'x')").run();
  assert.deepEqual(backfillPlan(db, { now: NOW }).items.find((x) => x.id === 2).need, [["2026-10-06", "2026-10-07"], ["2026-10-09", "2026-10-09"]]);
  fileHistory(db, { item: 2, days: [{ day: "2026-10-07", price: 480 }] }, NOW);
  assert.deepEqual(backfillPlan(db, { now: NOW }).items.find((x) => x.id === 2).need, [["2026-10-09", "2026-10-09"]]);
});

test("a capture is inert data: bad days, a Cash-less item and stored days are handled without guessing", () => {
  const db = mk();
  const r = fileHistory(db, { item: 1, days: [
    { day: "2026-10-07", price: 900 }, { day: "2026-10-07", price: 1 }, { day: "2026-10-05", price: 5 }, { day: "2026-10-10", price: 5 },
    { day: "2026-13-01", price: 5 }, { day: "2026-10-08", price: -4 }, { day: "2026-10-08", price: 1.5 }, { day: "x", price: 3 }, null] }, NOW);
  assert.equal(r.filed, 1); assert.equal(r.rejected, 8);
  assert.equal(fileHistory(db, { item: 1, days: [{ day: "2026-10-07", price: 777 }] }, NOW).kept, 1);
  assert.equal(itemDays(db, 1)[0].price, 900);
  assert.equal(fileHistory(db, { item: 3, days: [{ day: "2026-10-07", price: 9 }] }, NOW).unmatched, true);
  assert.equal(fileHistory(db, { item: 999, days: [] }, NOW).unmatched, true);
  assert.equal(fileHistory(db, { game_id: 222, days: [{ day: "2026-10-06", price: 40 }] }, NOW).filed, 1);
});

test("portfolio value carries a price over gaps and counts an item from the day it was bought", () => {
  const db = mk();
  fileHistory(db, { item: 1, days: [{ day: "2026-10-06", price: 100 }, { day: "2026-10-08", price: 200 }] }, NOW);
  fileHistory(db, { item: 2, days: [{ day: "2026-10-07", price: 10 }] }, NOW);
  const v = portfolioValue(db, [{ name: "pink bean hat", qty: 2 }, { name: "Red Scarf", qty: 3, since: "2026-10-08" }, { name: "Sword", qty: 1 }]);
  assert.deepEqual(v.series, [{ day: "2026-10-06", value: 200, items: 1 }, { day: "2026-10-07", value: 200, items: 1 }, { day: "2026-10-08", value: 430, items: 2 }]);
  assert.deepEqual(v.unmatched, ["Sword"]);
  assert.equal(v.first, RELEASE_DAY);
});

test("ranges join consecutive days", () => {
  assert.deepEqual(toRanges(["2026-10-06", "2026-10-07", "2026-10-09"]), [["2026-10-06", "2026-10-07"], ["2026-10-09", "2026-10-09"]]);
});
