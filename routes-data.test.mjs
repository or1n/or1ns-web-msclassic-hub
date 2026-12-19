import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dataGetRoutes } from "./routes-data.mjs";

const call = (DATA, path) => new Promise((resolve) => {
  const req = { method: "GET", url: path, headers: {} };
  const send = (_q, _r, status, body) => resolve({ status, body });
  dataGetRoutes.dispatch(req, {}, path, { send, DATA, db: null }).then((h) => { if (!h) resolve({ status: 404, unrouted: true }); });
});

test("reference read routes: 404 with a hint when the file is missing, the file when present", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-data-"));
  try {
    for (const [path, file] of [["/api/looks-catalog", "looks-catalog.json"], ["/api/looks-available", "looks-available.json"], ["/api/crate-index", "crate-index.json"], ["/api/npc-shops", "npc-shops.json"]]) {
      const miss = await call(DATA, path);
      assert.equal(miss.status, 404, path);
      assert.ok(/no /.test(miss.body.error), path);
      mkdirSync(join(DATA, "reference"), { recursive: true });
      writeFileSync(join(DATA, "reference", file), JSON.stringify({ ok: path }));
      const hit = await call(DATA, path);
      assert.equal(hit.status, 200, path);
      assert.deepEqual(hit.body, { ok: path });
    }
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});

test("the table lists its routes for the API docs", () => {
  const paths = dataGetRoutes.list().map((r) => r.path);
  for (const p of ["/api/crates", "/api/coverage", "/api/buffs", "/api/crafting"]) assert.ok(paths.includes(p), p);
});

test("market read routes are in a table too", async () => {
  const { marketGetRoutes } = await import("./routes-market.mjs");
  const paths = marketGetRoutes.list().map((r) => r.path);
  for (const p of ["/api/listings", "/api/history", "/api/inflation", "/api/prefs"]) assert.ok(paths.includes(p), p);
});

test("write routes sit in tables with their body limit documented", async () => {
  const { dataPostRoutes } = await import("./routes-data.mjs");
  const { marketPostRoutes } = await import("./routes-market.mjs");
  assert.ok(dataPostRoutes.list().every((r) => r.limit > 0));
  assert.ok(marketPostRoutes.list().some((r) => r.path === "/api/sales"));
  assert.ok(dataPostRoutes.list().some((r) => r.path === "/api/overlay/live"));
});

test("/api/items: site_sub filters, and % or _ in a search are plain letters", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { apiRoutes } = await import("./routes-api.mjs");
  const db = new DatabaseSync(":memory:");
  const { ALL_MIGRATIONS } = await import("./lib/db.mjs");
  for (const m of ALL_MIGRATIONS) { if (m.sql) db.exec(m.sql); else if (m.up) m.up(db); }
  db.prepare("INSERT INTO items (id, name, site_sub, updated_at) VALUES (1, 'Steely Throwing-Knives', 'Throwing Star', 't'), (2, '100% Cotton Hat', 'Hat', 't'), (3, 'Plain Hat', 'Hat', 't')").run();
  const get = (path) => new Promise((resolve) => {
    const u = new URL("http://x" + path);
    apiRoutes.dispatch({ method: "GET", url: path, headers: {}, socket: { remoteAddress: "127.0.0.1" } }, {}, u.pathname, { db, DATA: "C:/nonexistent-hub-test", url: u, send: (_q, _r, st, b) => resolve({ st, b }) }).then((h) => { if (!h) resolve({ st: 404 }); });
  });
  const a = await get("/api/items?site_sub=Throwing%20Star&fields=name");
  assert.equal(a.b.items.length, 1);
  assert.equal((await get("/api/items?q=%25")).b.items.length, 1);   // only the name that really holds a percent sign
  assert.equal((await get("/api/items?q=_")).b.items.length, 0);
});

test("buffwatch arm: the start key is cut to 20 characters and echoed", async () => {
  const { dataMoreRoutes } = await import("./routes-data.mjs");
  const { Readable } = await import("node:stream");
  const out = await new Promise((resolve) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ key: "F".repeat(40), armed: true }))]), { method: "POST", url: "/api/buffwatch/arm", headers: {} });
    dataMoreRoutes.dispatch(req, {}, "/api/buffwatch/arm", { send: (_q, _r, st, b) => resolve({ st, b }), DATA: "x", db: null });
  });
  assert.equal(out.st, 200);
  assert.deepEqual(out.b, { ok: true, key: "F".repeat(20), armed: true });
  const bad = await new Promise((resolve) => {
    const req = Object.assign(Readable.from([Buffer.from("{nope")]), { method: "POST", url: "/api/buffwatch/arm", headers: {} });
    dataMoreRoutes.dispatch(req, {}, "/api/buffwatch/arm", { send: (_q, _r, st, b) => resolve({ st, b }), DATA: "x", db: null });
  });
  assert.equal(bad.st, 400);
});
