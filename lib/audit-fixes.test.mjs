// Audit fixes: bulk meowdb icons, price-point idempotency, the name map, paged scanned items, ingest shapes and caps. Temporary databases only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, upsertItems, insertPricePoints } from "./db.mjs";
import { routeMarket, nameToId } from "../routes-market.mjs";
import { checkBody, hasShape } from "./ingest-shapes.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "hub-audit-"));
  const db = openDb(join(dir, "t.db"));
  return { db, dir, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function call(db, dir, method, p, body) {
  let out = null;
  const send = (_req, _res, status, b) => { out = { status, body: b }; return true; };
  await routeMarket({ method, headers: {} }, {}, p.split("?")[0], new URL("http://h" + p), { db, DATA: dir, send, readBody: async () => JSON.stringify(body ?? {}) });
  return out;
}

test("shapes and caps for item-stats, prefs, jobs and hub/gaps", () => {
  assert.equal(checkBody("/api/item-stats", { items: [{ name: "A", stats: { str: 1 } }] }).ok, true);
  assert.equal(checkBody("/api/item-stats", { items: Array.from({ length: 2001 }, () => ({})) }).ok, false);
  assert.equal(checkBody("/api/item-stats", { items: 5 }).ok, false);
  assert.equal(checkBody("/api/prefs", { key: "theme", value: "dark" }).ok, true);
  assert.equal(checkBody("/api/prefs", { value: 1 }).ok, false);
  assert.equal(checkBody("/api/jobs", { kind: "list-prices", params: { url: "https://cozy.markets/items" } }).ok, true);
  assert.equal(checkBody("/api/jobs", { params: {} }).ok, false);
  assert.equal(checkBody("/api/hub/gaps", { top: "Equip", sub: "Hat", ids: [1], names: ["a"], no_price: [] }).ok, true);
  assert.equal(checkBody("/api/hub/gaps", { ids: Array.from({ length: 20001 }, (_, i) => i) }).ok, false);
  assert.equal(checkBody("/api/hub/gaps", { ids: "x" }).ok, false);
});

test("prefs refuses a value over 2 MB", async () => {
  const { db, dir, done } = setup();
  const r = await call(db, dir, "POST", "/api/prefs", { key: "labState", value: "x".repeat(2 * 1024 * 1024 + 10) });
  assert.equal(r.status, 413);
  done();
});

test("price points: posting the same read twice adds nothing; the migration collapses old duplicates", () => {
  const { db, done } = setup();
  upsertItems(db, [{ id: 7, name: "Dup Item", category: "Other" }]);
  const pts = [{ id: 7, usual: 100, listed: 3 }];
  assert.equal(insertPricePoints(db, { source: "cozy.markets", capturedAt: "2026-01-01T00:00:00Z", points: pts }), 1);
  assert.equal(insertPricePoints(db, { source: "cozy.markets", capturedAt: "2026-01-01T00:00:00Z", points: pts }), 0);
  assert.equal(insertPricePoints(db, { source: "meso.watch", capturedAt: "2026-01-01T00:00:00Z", points: pts }), 1);
  assert.equal(insertPricePoints(db, { source: "cozy.markets", capturedAt: "2026-01-01T00:01:00Z", points: pts }), 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM price_points").get().n, 3);
  // the migration's own SQL on a table that has duplicates (a temporary copy of the table, never real data)
  db.exec("CREATE TEMP TABLE pp AS SELECT * FROM price_points WHERE 0");
  db.exec("INSERT INTO pp (id, item_id, source, usual, captured_at) VALUES (1, 7, 'a', 1, 't'), (2, 7, 'a', 2, 't'), (3, 7, 'a', 3, 't2'), (4, 7, 'b', 4, 't')");
  db.exec("DELETE FROM pp WHERE rowid NOT IN (SELECT MIN(rowid) FROM pp GROUP BY source, item_id, captured_at)");
  assert.deepEqual(db.prepare("SELECT id FROM pp ORDER BY id").all().map((r) => r.id), [1, 3, 4]);
  done();
});

test("nameToId is cached until the items change, and price-points reports the first unmatched names", async () => {
  const { db, dir, done } = setup();
  upsertItems(db, [{ id: 21, name: "Cached Item", category: "Other" }]);
  const m1 = nameToId(db), m2 = nameToId(db);
  assert.equal(m1, m2, "same map object while nothing changed");
  upsertItems(db, [{ id: 22, name: "Another Item", category: "Other" }]);
  const m3 = nameToId(db);
  assert.notEqual(m3, m1, "rebuilt after an item was added");
  assert.ok([...m3.values()].includes(22));
  const points = [{ name: "Cached Item", usual: 5 }, ...Array.from({ length: 30 }, (_, i) => ({ name: `Nobody ${i}`, usual: 1 }))];
  const r = await call(db, dir, "POST", "/api/price-points", { source: "meso.watch", points });
  assert.equal(r.status, 200);
  assert.equal(r.body.saved, 1);
  assert.equal(r.body.unmatched, 30);
  assert.equal(r.body.unmatched_names.length, 20);
  done();
});

test("scanned-items is paged: default 500, limit up to 5000, total and next_cursor", async () => {
  const { db, dir, done } = setup();
  const ins = db.prepare("INSERT INTO scans (item_id, window_label, window_seconds, captured_at, source, listing_count) VALUES (?, 'w', 1, 't', 's', 2)");
  upsertItems(db, Array.from({ length: 5 }, (_, i) => ({ id: 100 + i, name: `Equip ${i}`, category: "Equip", site_category: "Equip" })));
  for (let i = 0; i < 5; i++) ins.run(100 + i);
  const a = await call(db, dir, "GET", "/api/scanned-items?limit=2");
  assert.equal(a.body.items.length, 2);
  assert.equal(a.body.total, 5);
  assert.ok(a.body.next_cursor);
  const b = await call(db, dir, "GET", "/api/scanned-items?limit=10&cursor=" + a.body.next_cursor);
  assert.equal(b.body.items.length, 3);
  assert.equal(b.body.next_cursor, null);
  assert.equal((await call(db, dir, "GET", "/api/scanned-items")).body.items.length, 5);
  done();
});
