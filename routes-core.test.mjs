// C12: the hub's own small routes on a route table answer as the old `if` checks did. Temporary database and data folder.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./lib/db.mjs";
import { createCoreRoutes } from "./routes-core.mjs";

const setup = () => { const dir = mkdtempSync(join(tmpdir(), "hub-core-")), db = openDb(join(dir, "t.db")); return { dir, db, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } }; };
const call = async (routes, method, path, body, extra = {}) => {
  let out = null; const text = body === undefined ? "" : JSON.stringify(body);
  const req = { method, url: path, headers: {}, socket: { remoteAddress: "127.0.0.1" }, bodyPromise: Promise.resolve(text) };
  const handled = await routes.dispatch(req, {}, path.split("?")[0], { send: (_q, _r, status, b) => { out = { status, body: b }; return true; }, url: new URL(path, "http://h"), ...extra });
  return handled ? out : null;
};

test("health and ready", async () => {
  const { db, dir, done } = setup();
  try {
    const r = createCoreRoutes({ db, DATA: dir });
    assert.deepEqual((await call(r, "GET", "/health")).body, { ok: true });
    const rd = await call(r, "GET", "/ready");
    assert.equal(rd.status, 200); assert.equal(rd.body.ready, true); assert.ok(rd.body.denials, "the host sees the denial counter (G-10)");
  } finally { done(); }
});

test("db summary, catalogue and an unknown path", async () => {
  const { db, dir, done } = setup();
  try {
    const r = createCoreRoutes({ db, DATA: dir });
    assert.equal((await call(r, "GET", "/api/db/summary")).status, 200);
    assert.equal((await call(r, "GET", "/api/db/latest")).status, 200);
    const cat = await call(r, "GET", "/api/catalog"); assert.equal(cat.status, 200); assert.ok(Array.isArray(cat.body.items));
    assert.equal((await call(r, "POST", "/api/catalog", { nope: 1 })).status, 400, "items array is required");
    assert.equal((await call(r, "POST", "/api/catalog", { items: [] })).status, 200);
    assert.equal(await call(r, "GET", "/api/other"), null, "not ours: the next handler gets it");
    assert.equal((await call(r, "GET", "/api/nexon/post/news/7")).status, 404, "no such post");
    assert.equal(await call(r, "GET", "/api/nexon/post/other/7"), null, "kind is limited to news and general-post");
  } finally { done(); }
});

test("the table lists the moved routes for the API docs", () => {
  const paths = createCoreRoutes().list().map((x) => `${x.method} ${x.path}`);
  for (const p of ["GET /health", "GET /ready", "GET /__build", "GET /api/extension/build", "POST /api/nexon/post", "GET /api/nexon/posts", "GET /api/nexon/changes", "GET /api/nexon/dyeable", "GET /api/db/summary", "GET /api/db/latest", "GET /api/catalog", "POST /api/catalog", "GET /api/market/latest", "POST /api/ingest"]) assert.ok(paths.includes(p), p);
});
