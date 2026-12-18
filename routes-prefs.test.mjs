// /api/prefs/doc through the route with an in-memory store: create, update, 409 older, 412 If-Match, 512 KB cap, one-time import.
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { routePrefs } from "./routes-prefs.mjs";
import { createPrefDocs, DOC_MAX } from "./lib/prefs-doc.mjs";

function mk(legacy = () => null) {
  const m = new Map(), store = createPrefDocs({ get: (k) => m.get(k) || null, set: (k, value, updated_at) => m.set(k, { value, updated_at }) });
  const call = (method, app, body, headers = {}, q = "") => new Promise((resolve) => {
    const path = `/api/prefs/doc/${app}`, raw = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
    const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, headers });
    const send = (_q, _r, status, b) => { resolve({ status, body: b }); return true; };
    const readBody = async (r, max) => { let n = 0, s = ""; for await (const c of r) { n += c.length; if (n > max) throw Object.assign(new Error("big"), { status: 413 }); s += c; } return s; };
    routePrefs(req, {}, path, new URL("http://x" + path + q), { send, readBody, store, legacy }).then((h) => { if (h === null) resolve({ status: 404 }); });
  });
  return { call, store };
}

test("create, update, read back", async () => {
  const { call } = mk();
  assert.equal((await call("GET", "market")).body.doc, null);
  assert.equal((await call("PUT", "market", { v: 1, doc: { a: 1 }, updated_at: "2026-01-01T00:00:00Z" })).status, 200);
  assert.equal((await call("PUT", "market", { v: 1, doc: { a: 2 }, updated_at: "2026-01-02T00:00:00Z" })).status, 200);
  assert.deepEqual((await call("GET", "market")).body.doc, { a: 2 });
});
test("409 when older, with the stored document", async () => {
  const { call } = mk();
  await call("PUT", "scroll-lab", { doc: { a: 2 }, updated_at: "2026-01-02T00:00:00Z" });
  const r = await call("PUT", "scroll-lab", { doc: { a: 1 }, updated_at: "2026-01-01T00:00:00Z" });
  assert.equal(r.status, 409); assert.deepEqual(r.body.stored.doc, { a: 2 });
});
test("412 when If-Match is stale, 200 when current", async () => {
  const { call, store } = mk();
  await call("PUT", "sin-builder", { doc: { a: 1 }, updated_at: "2026-01-01T00:00:00Z" });
  assert.equal((await call("PUT", "sin-builder", { doc: { a: 2 } }, { "if-match": '"stale"' })).status, 412);
  assert.equal((await call("PUT", "sin-builder", { doc: { a: 3 } }, { "if-match": store.read("default", "sin-builder").etag })).status, 200);
});
test("512 KB cap, bad JSON, unknown app, bad profile", async () => {
  const { call } = mk();
  assert.equal((await call("PUT", "market", { doc: { big: "x".repeat(DOC_MAX) } })).status, 413);
  assert.equal((await call("PUT", "market", "{nope")).status, 400);
  assert.equal((await call("GET", "nope")).status, 404);
  assert.equal((await call("GET", "market", undefined, {}, "?profile=Bad%20Name")).status, 400);
});
test("first read imports the old mirror once, never over a stored document", async () => {
  const leg = () => ({ state: { "compass.mode": '"runs"' }, at: "2026-12-12T20:00:00.000Z" });
  const { call } = mk(leg);
  const a = await call("GET", "market");
  assert.deepEqual(a.body.doc, { "compass.mode": "runs" }); assert.equal(a.body.updated_at, "2026-12-12T20:00:00.000Z");
  await call("PUT", "market", { doc: { "compass.mode": "groups" }, updated_at: "2026-12-18T00:00:00Z" });
  assert.equal((await call("GET", "market")).body.doc["compass.mode"], "groups");
});
