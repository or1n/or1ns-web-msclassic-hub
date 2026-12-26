import { test } from "node:test";
import assert from "node:assert/strict";
import { byAge } from "./crate-queue.mjs";
import { cozyIds } from "./cozy-ids.mjs";
import { sameRun } from "./crate-index.mjs";
import { openDb } from "./db.mjs";

test("a crate queue keeps every item: never read and stale first", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const r = byAge([{ url: "fresh", readAt: "2026-12-25T11:00:00Z" }, { url: "stale", readAt: "2026-12-24T11:00:00Z" }, { url: "never", readAt: null }], now);
  assert.deepEqual(r, { todo: ["never", "stale"], done: ["fresh"] });
});

test("cozy jobs leave out ids the hub numbered itself and cozy never sent", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO items (id, name, category, source, meowdb_id, updated_at) VALUES (?, ?, 'Other', ?, ?, '2026-12-01')");
  add.run(564, "Coconut Knife", "cozy.markets", 564); add.run(1002000, "Game Hat", "game", null); add.run(1002001, "Seen Hat", "game", null);
  db.prepare("INSERT INTO price_points (item_id, source, captured_at) VALUES (1002001, 'cozy.markets', '2026-12-01')").run();
  assert.deepEqual(cozyIds(db, [564, 1002000, 1002001, 77]), [564, 1002001, 77]);
  db.close();
});

test("one crate under two names is one run", () => {
  const items = [{ name: "Santa Hat" }, { name: "Santa Suit" }];
  assert.equal(sameRun({ start: "2026-12-16T08:00Z", items }, { start: "2026-12-16T08:00:00Z", items }), true);
  assert.equal(sameRun({ start: "2026-12-02", items }, { start: "2026-12-16", items }), false);
});

import { insertPricePoints, latestPriceList } from "./db.mjs";
test("a meso.watch API price is stored with its attribution and read back with the fixed credit", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1, 'A', 'Other', '2026-12-01')").run();
  insertPricePoints(db, { source: "meso.watch", capturedAt: "2026-12-25T00:00:00Z", context: { attribution: "posted text" }, jobId: null, points: [{ id: 1, usual: 5 }] });
  assert.match(String(db.prepare("SELECT context_json AS c FROM price_points").get().c), /attribution/);
  assert.deepEqual(latestPriceList(db, { source: "any" }).items[0].attribution, { name: "MesoWatch, 4-hour delayed", url: "https://meso.watch/" });
  db.close();
});

test("a newer read without an average keeps the newest average there is", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1, 'A', 'Other', '2026-12-01')").run();
  const add = (capturedAt, point) => insertPricePoints(db, { source: "cozy.markets", capturedAt, context: {}, jobId: null, points: [{ id: 1, ...point }] });
  add("2026-12-25T00:00:00Z", { usual: 500, listed: 3 });
  add("2026-12-25T00:30:00Z", { usual: null, listed: 9 });
  const [row] = latestPriceList(db).items;
  assert.deepEqual([row.usual, row.listed], [500, 9]);
  db.close();
});
