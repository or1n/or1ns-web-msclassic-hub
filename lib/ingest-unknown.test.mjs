// Ingest never fails on an unknown or merged item id: every path resolves the id (item_merges, cozy.markets id in item_ids)
// and skips what is still unknown with a counted warning, with the item-reference triggers and foreign keys switched on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, upsertItems, insertPricePoints, insertScan, knownItemId, ingestSkips } from "./db.mjs";
import { installItemGuards } from "./game-link.mjs";
import { addAlias, ensureAliases } from "./aliases.mjs";
import { routeMarket } from "../routes-market.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "hub-unknown-"));
  const db = openDb(join(dir, "t.db"));
  try { ensureAliases(db); } catch { /* made by openDb */ }
  db.exec("PRAGMA foreign_keys = ON");
  upsertItems(db, [{ id: 10, name: "Known Item", category: "Other" }]);
  db.prepare("INSERT OR REPLACE INTO item_merges (old_id, new_id, merged_at) VALUES (99, 10, 'x')").run();
  installItemGuards(db);
  return { db, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
/** Calls a hub route with a JSON body and returns { status, body }. */
async function post(db, p, body) {
  let out = null;
  const send = (_req, _res, status, b) => { out = { status, body: b }; return true; };
  await routeMarket({ method: "POST", headers: {}, bodyPromise: Promise.resolve(JSON.stringify(body)) }, {}, p, new URL("http://h" + p), { db, DATA: tmpdir(), send, readBody: async () => JSON.stringify(body) });
  return out;
}

test("knownItemId follows merges and returns null for unknown ids", () => {
  const { db, done } = setup();
  assert.equal(knownItemId(db, 10), 10);
  assert.equal(knownItemId(db, 99), 10);
  assert.equal(knownItemId(db, 123456), null);
  done();
});

test("price points: unknown ids are skipped and counted, merged ids file under the kept item", () => {
  const { db, done } = setup();
  const before = ingestSkips["price-points"] || 0;
  // the same item at the same read time is one row now (a merged id counts as the same item), so the merged id is posted for another read
  const n = insertPricePoints(db, { source: "t", capturedAt: "2026-12-13", points: [{ id: 10, usual: 1 }, { id: 777777, usual: 3 }] }) + insertPricePoints(db, { source: "t", capturedAt: "2026-12-14", points: [{ id: 99, usual: 2 }] });
  assert.equal(n, 2);
  assert.equal(ingestSkips["price-points"], before + 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM price_points WHERE item_id = 10").get().n, 2);
  done();
});

test("scans and listings: an unknown item is skipped, not thrown", () => {
  const { db, done } = setup();
  assert.equal(insertScan(db, { itemId: 888888, windowLabel: "24 hours", capturedAt: "2026-12-13", listings: [{ price: 5 }] }), null);
  assert.ok(insertScan(db, { itemId: 99, windowLabel: "24 hours", capturedAt: "2026-12-13", listings: [{ price: 5 }] }) > 0);
  done();
});

test("aliases: an unknown item gets no alias and no error", () => {
  const { db, done } = setup();
  assert.equal(addAlias(db, 555555, "Some Name"), false);
  done();
});

test("routes: sales, market snapshot and listing flags answer 200 for an unknown item", async () => {
  const { db, done } = setup();
  const sale = { sold_at: "2026-12-13T00:00:00Z", price: 100 };
  for (const [p, body] of [["/api/sales", { item_id: 444444, rows: [sale] }], ["/api/market-snapshot", { item_id: 444444, stats: { count: 1 } }], ["/api/listing-flags", { item_id: 444444, sig: "a" }],
    ["/api/price-points", { source: "t", points: [{ id: 444444, name: null, usual: 1 }] }]]) {
    const r = await post(db, p, body);
    assert.equal(r?.status, 200, p + " " + JSON.stringify(r?.body));
  }
  const r = await post(db, "/api/sales", { item_id: 99, rows: [sale] });
  assert.equal(r.body.added, 1);
  assert.equal(db.prepare("SELECT item_id FROM sales").get().item_id, 10);
  done();
});
