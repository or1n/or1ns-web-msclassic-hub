// /api/hub/items: the "no sub-category" marker. A temporary in-memory database, never the live one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb as openBare } from "./lib/db.mjs";
import { ensureGameTables } from "./lib/game-import.mjs";
import { memo } from "./lib/memo.mjs";
import { routeHubDb } from "./routes-hubdb.mjs";
import { NO_SUB } from "./web/js/web-logic.mjs";

const openDb = (f) => { const db = openBare(f); ensureGameTables(db); return db; };

test("sub=__none returns only the items without a sub-category", async () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO items (id, name, category, site_category, site_sub, updated_at) VALUES (?, ?, ?, ?, ?, '2026-01-01')");
  add.run(1, "Sorted thing", "Use", "Use", "Potion"); add.run(2, "Loose thing", "Use", "Use", null);
  let body;
  const url = new URL("http://x/api/hub/items?top=Use&sub=" + NO_SUB);
  await routeHubDb({ method: "GET", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, {}, url.pathname, url, { db, send: (_q, _s, _c, b) => { body = b; return true; }, DATA: ".", readBody: async () => "" });
  assert.deepEqual(body.items.map((x) => x.id), [2]);
});

test("job=Thief also returns items two classes can wear", async () => {
  memo.clear("hub-items-base");
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO items (id, name, category, site_category, job, updated_at) VALUES (?, ?, 'Other', 'Equip', ?, '2026-01-01')");
  add.run(11, "Zeta one", "Thief"); add.run(12, "Zeta two", "Warrior/Thief"); add.run(13, "Zeta three", "Mage");
  let body;
  const url = new URL("http://x/api/hub/items?job=Thief&q=zeta");
  await routeHubDb({ method: "GET", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, {}, url.pathname, url, { db, send: (_q, _s, _c, b) => { body = b; return true; }, DATA: ".", readBody: async () => "" });
  assert.deepEqual(body.items.map((x) => x.id).sort(), [11, 12]);
});

test("an item with nothing listed or sold at the last read has no market price and counts as complete", async () => {
  memo.clear("hub-items-base");
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO items (id, name, category, site_category, updated_at) VALUES (?, ?, 'Use', 'Use', '2026-01-01')");
  add.run(21, "Nobody sells"); add.run(22, "Sold before"); add.run(23, "Never read");
  const snap = db.prepare("INSERT INTO market_snapshots (item_id, captured_at, source, listed, sold) VALUES (?, ?, 'cozy.markets', ?, ?)");
  snap.run(21, "2026-01-01", 3, 1); snap.run(21, "2026-01-02", 0, 0); snap.run(22, "2026-01-02", 0, 4);
  let body;
  const ctx = { db, send: (_q, _s, _c, b) => { body = b; return true; }, DATA: ".", readBody: async () => ({}) };
  const call = async (method, path) => { const url = new URL("http://x" + path); await routeHubDb({ method, headers: {}, socket: { remoteAddress: "127.0.0.1" } }, {}, url.pathname, url, ctx); return body; };
  assert.deepEqual((await call("GET", "/api/hub/items?only=untraded")).items.map((x) => x.id), [21]);
  const gaps = await call("POST", "/api/hub/gaps");
  assert.equal(gaps.price.have, 1);
  assert.equal(gaps.price.untraded, 1);
  assert.deepEqual(gaps.price.ids.sort(), [22, 23]);
});
