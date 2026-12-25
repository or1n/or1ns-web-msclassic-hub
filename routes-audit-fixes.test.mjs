// Regression tests for the 2026-12-25 audit findings (server side). Temporary databases and folders only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./lib/db.mjs";
import { createMemo } from "./lib/memo.mjs";
import { bodyLimit, hasShape } from "./lib/ingest-shapes.mjs";
import { mergeCatalog, readCatalog } from "./routes-catalog.mjs";
import { dataPostRoutes } from "./routes-data.mjs";
import { marketWriteRoutes, marketGetRoutes } from "./routes-market.mjs";
import { createCoreRoutes } from "./routes-core.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "audit-routes-"));

test("M1: a meowdb card links one item and keeps ids already set", async () => {
  const db = openDb(join(tmp(), "t.db")), DATA = tmp();
  const add = db.prepare("INSERT INTO items (id, name, category, site_sub, meowdb_id, updated_at) VALUES (?, ?, 'Other', ?, ?, 'x')");
  add.run(1, "Cloth Vest", "Top", 111); add.run(2, "Cloth Vest", "Overall", null);
  let status = 0;
  const req = { method: "POST", bodyPromise: Promise.resolve(JSON.stringify({ html: "<h1>Cloth Vest</h1>" })) };
  const route = dataPostRoutes.list().find((r) => r.path === "/api/meowdb/card");
  assert.ok(route);
  await dataPostRoutes.dispatch(req, {}, "/api/meowdb/card", { db, DATA, send: (q, r, s) => { status = s; } });
  assert.ok(status === 200 || status === 400, String(status));
  assert.deepEqual(db.prepare("SELECT meowdb_id FROM items ORDER BY id").all().map((r) => r.meowdb_id), [111, null]);
  db.close();
});

test("M2: posts to the catalogue at the same time lose nothing", async () => {
  const dir = tmp();
  await Promise.all(Array.from({ length: 8 }, (_, i) => mergeCatalog(dir, [{ id: i + 1, name: "Item " + i }])));
  assert.equal((await readCatalog(dir)).items.length, 8);
});

test("L2: every shaped route is read with its own limit", () => {
  for (const t of [createCoreRoutes(), dataPostRoutes, marketWriteRoutes]) {
    for (const r of t.list()) if (r.method === "POST" && hasShape(r.path)) assert.equal(bodyLimit(r.path), r.limit, r.path);
  }
});

test("L3: the memo drops the oldest keys past its cap", () => {
  const m = createMemo({ max: 3 });
  for (let i = 0; i < 10; i++) m.get("k" + i, {}, () => i);
  assert.equal(m.size(), 3);
});

test("L10: listings of a merged id are those of the item it was merged into", async () => {
  const db = openDb(join(tmp(), "t.db"));
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (2, 'A', 'Other', 'x')").run();
  db.prepare("INSERT INTO item_merges (old_id, new_id, merged_at) VALUES (1, 2, 'x')").run();
  let body = null;
  const url = new URL("http://hub/api/history?item_id=1");
  await marketGetRoutes.dispatch({ method: "GET" }, {}, "/api/history", { db, url, send: (q, r, s, b) => { body = b; } });
  assert.equal(body.item_id, 2);
  db.close();
});

test("meso price history is one row per day and currency, the latest of that day, paged", async () => {
  const db = openDb(join(tmp(), "t.db"));
  const add = db.prepare("INSERT INTO meso_prices (source, currency, per_1k, captured_at) VALUES ('g2g.com', ?, ?, ?)");
  for (let i = 0; i < 300; i++) add.run("USD", i + 1, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString());   // one day, many reads
  add.run("EUR", 7, "2026-01-01T05:00:00.000Z"); add.run("USD", 500, "2025-12-31T05:00:00.000Z");
  const get = async (query) => {
    let body = null;
    await marketGetRoutes.dispatch({ method: "GET", headers: {}, socket: { remoteAddress: "127.0.0.1" } }, {}, "/api/meso-prices", { db, url: new URL("http://hub/api/meso-prices" + query), send: (q, r, s, b) => { body = b; } });
    return body;
  };
  const all = await get("");
  assert.equal(all.total, 3); assert.equal(all.next_cursor, null); assert.ok(all.latest.length);
  assert.deepEqual(all.history.map((r) => r.per_1k).sort((a, b) => a - b), [7, 300, 500]);
  const first = await get("?limit=2");
  assert.equal(first.history.length, 2);
  const rest = await get("?limit=2&cursor=" + first.next_cursor);
  assert.deepEqual(rest.history.map((r) => r.per_1k), [500]);
  db.close();
});
