import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { MARKET2_MIGRATIONS } from "./lib/db-migrations-market2.mjs";
import { marketWriteRoutes } from "./routes-market.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    marketWriteRoutes.dispatch(req, {}, u.pathname, { db, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
const fresh = () => { const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE rate_limits (id INTEGER PRIMARY KEY, host TEXT NOT NULL, path TEXT, wait_ms INTEGER, at TEXT NOT NULL);"); MARKET2_MIGRATIONS.find((m) => m.name === "m43-rate-limit-detail").run(db); return db; };

test("rate-limits: a host is stored, a missing host and bad JSON are refused", async () => {
  const db = fresh();
  assert.equal((await call(db, "POST", "/api/rate-limits", { host: "meowdb.com", path: "/x", wait_ms: 500 })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM rate_limits").get().n, 1);
  assert.equal((await call(db, "POST", "/api/rate-limits", { path: "/x" })).status, 400);
  assert.equal((await call(db, "POST", "/api/rate-limits", [])).status, 400);
  assert.equal((await call(db, "POST", "/api/rate-limits", "{not json")).status, 400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM rate_limits").get().n, 1);
});
test("rate-limits: a body over the 4 KB limit is 413", async () => {
  const r = await call(fresh(), "POST", "/api/rate-limits", { host: "a", path: "x".repeat(9000) });
  assert.equal(r.status, 413);
});
test("external-ids: the source name is checked before anything is stored", async () => {
  const db = fresh();
  assert.equal((await call(db, "POST", "/api/external-ids", { source: "Bad Source!", rows: [] })).status, 400);
  assert.equal((await call(db, "POST", "/api/external-ids", { source: "kerning.gg", rows: "no" })).status, 400);
});
test("listing-flags and ext-log refuse a body without the needed fields", async () => {
  const db = fresh();
  assert.equal((await call(db, "POST", "/api/listing-flags", { item_id: 1 })).status, 400);
  assert.equal((await call(db, "POST", "/api/ext-log", { lines: [] })).status, 400);
});
test("a body the server already read (req.bodyPromise) is used, not read twice", async () => {
  const db = fresh(), req = Object.assign(Readable.from([]), { method: "POST", url: "/api/rate-limits", headers: {}, bodyPromise: Promise.resolve(JSON.stringify({ host: "x.com" })) });
  const out = await new Promise((resolve) => marketWriteRoutes.dispatch(req, {}, "/api/rate-limits", { db, send: (_q, _r, status) => resolve(status), url: new URL("http://x/api/rate-limits") }));
  assert.equal(out, 200);
});
