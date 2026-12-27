// /api/hub/items: the "no sub-category" marker. A temporary in-memory database, never the live one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "./lib/db.mjs";
import { memo } from "./lib/memo.mjs";
import { routeHubDb } from "./routes-hubdb.mjs";
import { NO_SUB } from "./web/js/web-logic.mjs";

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
