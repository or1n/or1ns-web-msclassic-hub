import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./db.mjs";
import { snapshotToday, mergeMeowdbDays, backfillPlan, fileHistory, portfolioValue, itemDays, toRanges, RELEASE_DAY } from "./nx-ledger.mjs";

const NOW = Date.parse("2026-10-10T12:00:00Z");
function mk() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, category TEXT, usual INTEGER, game_id INTEGER, site_category TEXT)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m23-nx-ledger-days")) db.exec(m.sql);
  db.prepare("INSERT INTO items VALUES (1,'Pink Bean Hat','Cash',1000,111,NULL),(2,'Red Scarf','Cash',500,222,NULL),(3,'Sword','Equip',900,333,NULL),(4,'No Price','Cash',NULL,444,NULL)").run();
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
  assert.deepEqual(v.series, [{ day: "2026-10-06", value: 200, items: 1, held: 2 }, { day: "2026-10-07", value: 200, items: 1, held: 2 }, { day: "2026-10-08", value: 430, items: 2, held: 3 }]);
  assert.deepEqual(v.unmatched, ["Sword"]);
  assert.equal(v.first, RELEASE_DAY);
});

test("ranges join consecutive days", () => {
  assert.deepEqual(toRanges(["2026-10-06", "2026-10-07", "2026-10-09"]), [["2026-10-06", "2026-10-07"], ["2026-10-09", "2026-10-09"]]);
});

test("meowdb days fill only the gaps: a stored day is never overwritten and a second merge adds nothing", () => {
  const db = mk();
  for (const m of ALL_MIGRATIONS.filter((x) => x.sql.includes("CREATE TABLE daily_prices"))) db.exec(m.sql);
  fileHistory(db, { item: 1, days: [{ day: "2026-10-08", price: 900 }] }, NOW);
  const ins = db.prepare("INSERT INTO daily_prices (item_id, day, source, median, captured_at) VALUES (?, ?, ?, ?, 'x')");
  ins.run(1, "2026-10-07", "meowdb", 800); ins.run(1, "2026-10-08", "meowdb", 111); ins.run(1, "2026-10-09", "meowdb-sold", 5); ins.run(3, "2026-10-07", "meowdb", 9);
  assert.equal(mergeMeowdbDays(db, NOW), 1);
  assert.equal(mergeMeowdbDays(db, NOW), 0);
  const d = itemDays(db, 1);
  assert.deepEqual(d.map((x) => [x.day, x.price, x.source]), [["2026-10-07", 800, "meowdb"], ["2026-10-08", 900, "cozy.markets"]]);
});

test("a cash item filed under its kind (Cape) counts, from the row that has the history", () => {
  const db = mk();
  db.prepare("INSERT INTO items VALUES (20,'Seraphim Cape','Cape',NULL,NULL,'Cash'),(1107029,'Seraphim Cape','Cape',400000,1107029,'Cash')").run();
  assert.ok(snapshotToday(db).added >= 1);
  const v = portfolioValue(db, [{ name: "Seraphim Cape", qty: 2 }]);
  assert.deepEqual([v.unmatched.length, v.series.at(-1).value], [0, 800000]);
});

test("each day says how many lines were held, and curly quotes still match", () => {
  const db = mk();
  db.prepare("INSERT INTO items VALUES (30,'Black \"Hit Me\" Shirt','Top',100,NULL,'Cash')").run();
  snapshotToday(db);
  const v = portfolioValue(db, [{ name: "Black \u201cHit Me\u201d Shirt", qty: 1 }, { name: "No Price", qty: 1 }]);
  assert.deepEqual([v.unmatched.length, v.series.at(-1).items, v.series.at(-1).held], [0, 1, 2]);
});
