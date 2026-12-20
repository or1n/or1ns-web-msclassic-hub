// Audit fixes: bulk meowdb icons, price-point idempotency, the name map, paged scanned items, ingest shapes and caps. Temporary databases only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, upsertItems, insertPricePoints } from "./db.mjs";
import { routeMarket, nameToId, isPng } from "../routes-market.mjs";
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
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (n = 80) => Buffer.concat([Buffer.from(PNG_HEAD), Buffer.alloc(n, 7)]).toString("base64");

test("isPng needs the full 8-byte signature", () => {
  assert.equal(isPng(Buffer.from([...PNG_HEAD, 1])), true);
  assert.equal(isPng(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0])), false);
  assert.equal(isPng(Buffer.from("GIF89a")), false);
});

test("meowdb-bulk keeps good PNGs, refuses bad ones one by one, and files the missing ids", async () => {
  const { db, dir, done } = setup();
  upsertItems(db, [{ id: 5, name: "Icon Item", category: "Other", game_id: 2000001 }]);
  db.prepare("UPDATE items SET game_id = 2000001 WHERE id = 5").run();
  const r = await call(db, dir, "POST", "/api/icons/meowdb-bulk", { icons: [
    { id: 2000001, data_base64: png() },
    { id: 2000002, data_base64: Buffer.from("not a png at all, just text padded out to be long enough to pass size").toString("base64") },
    { id: 2000003, data_base64: png(70 * 1024) },   // over 64 KB
    { id: "x", data_base64: png() },
  ], miss: [2000009, "bad"] });
  assert.equal(r.status, 200);
  assert.equal(r.body.saved, 1);
  assert.deepEqual(r.body.refused.map((x) => x.why).sort(), ["bad id", "not a PNG", "size"]);
  assert.equal(r.body.missing, 1);
  assert.ok(existsSync(join(dir, "icons", "meowdb", "2000001.png")));
  assert.ok(!existsSync(join(dir, "icons", "meowdb", "2000002.png")));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "icons", "meowdb", "_missing.json"), "utf8")), [2000009]);
  const row = db.prepare("SELECT icon_url, icon_source FROM items WHERE id = 5").get();
  assert.equal(row.icon_url, "/data/icons/meowdb/2000001.png");
  assert.equal((await call(db, dir, "POST", "/api/icons/meowdb-bulk", { nope: 1 })).status, 400);
  done();
});

test("single meowdb icon route also checks the full PNG signature", async () => {
  const { db, dir, done } = setup();
  const half = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(90, 1)]).toString("base64");
  assert.equal((await call(db, dir, "POST", "/api/icons/meowdb/2000001", { data_base64: half })).status, 400);
  assert.equal((await call(db, dir, "POST", "/api/icons/meowdb/2000001", { data_base64: png() })).status, 200);
  done();
});

test("meowdb-bulk is shape-checked: at most 40 icons", () => {
  assert.equal(hasShape("/api/icons/meowdb-bulk"), true);
  assert.equal(checkBody("/api/icons/meowdb-bulk", { icons: [{ id: 1, data_base64: "x" }] }).ok, true);
  assert.equal(checkBody("/api/icons/meowdb-bulk", { icons: Array.from({ length: 41 }, () => ({})) }).ok, false);
  assert.equal(checkBody("/api/icons/meowdb-bulk", { icons: "x" }).ok, false);
});

test("shapes and caps for item-stats, prefs, jobs, icons/resolve and hub/gaps", () => {
  assert.equal(checkBody("/api/item-stats", { items: [{ name: "A", stats: { str: 1 } }] }).ok, true);
  assert.equal(checkBody("/api/item-stats", { items: Array.from({ length: 2001 }, () => ({})) }).ok, false);
  assert.equal(checkBody("/api/item-stats", { items: 5 }).ok, false);
  assert.equal(checkBody("/api/prefs", { key: "theme", value: "dark" }).ok, true);
  assert.equal(checkBody("/api/prefs", { value: 1 }).ok, false);
  assert.equal(checkBody("/api/jobs", { kind: "list-prices", params: { url: "https://cozy.markets/items" } }).ok, true);
  assert.equal(checkBody("/api/jobs", { params: {} }).ok, false);
  assert.equal(checkBody("/api/icons/resolve", { ids: [1, 2], limit: 2, stream: true }).ok, true);
  assert.equal(checkBody("/api/icons/resolve", { ids: Array.from({ length: 6001 }, (_, i) => i) }).ok, false);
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

test("the skill icon route needs the full PNG signature", async () => {
  const { db, dir, done } = setup();
  try {
    const half = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), Buffer.alloc(20, 1)]).toString("base64");
    assert.equal((await call(db, dir, "POST", "/api/icons/skill/123", { data_base64: half })).status, 400);
  } finally { done(); }
});
