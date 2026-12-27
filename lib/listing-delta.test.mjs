import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, insertScan } from "./db.mjs";
import { deltaBase, fullSet, mergeListings } from "./listing-delta.mjs";

const at = (min) => new Date(Date.parse("2026-01-01T12:00:00Z") + min * 60000).toISOString();
const row = (shop, price, min) => ({ shop, price, channel: 1, room: 2, listed_at: at(min), stats: {} });

test("new sightings replace their shop, sold ones go, old ones leave the window", () => {
  const older = [row("a", 100, -60), row("b", 200, -60), row("c", 300, -60), row("d", 400, -1500)];
  const out = mergeListings(older, [row("a", 90, 0)], [row("b", 200, -5)], 86400);
  assert.deepEqual(out.map((l) => [l.shop, l.price]), [["a", 90], ["c", 300]]);
});

test("a partial read needs a big enough, recent scan and builds on exactly that one", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1, 'Scroll', 'Use', '2026-01-01')").run();
  const listings = Array.from({ length: 120 }, (_, i) => row(`s${i}`, 100 + i, -30));
  const id = insertScan(db, { itemId: 1, windowLabel: "24 hours", windowSeconds: 86400, capturedAt: at(0), source: "cozy.markets", listings });
  const now = Date.parse(at(60));
  assert.equal(deltaBase(db, 1, 86400, now).scan_id, id);
  assert.equal(deltaBase(db, 1, 86400, now + 7 * 3600000), null);
  assert.equal(deltaBase(db, 1, 90000, now), null);
  assert.equal(fullSet(db, 1, { scan_id: id + 1 }, [], 86400), null);
});
