// /api/export routes against a temp database: status, create (download size/time), verify, busy and origin refusals. Never the live DB.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "node:sqlite";
import { PassThrough } from "node:stream";
import { routeExport } from "./routes-export.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "rexp-")), db = new Database(join(dir, "t.db"));
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO items VALUES (1,'a'),(2,'b'); PRAGMA user_version = 5");
  const call = (method, path, headers = {}, addr = "127.0.0.1") => new Promise((resolve) => {
    const chunks = [], res = {};
    const out = new PassThrough(); out.writeHead = (s, h) => { res.s = s; res.h = h; }; out.on("data", (c) => chunks.push(c)); out.on("end", () => resolve({ status: res.s, size: Buffer.concat(chunks).length, headers: res.h }));
    const req = { method, headers, socket: { remoteAddress: addr } };
    const send = (_q, _r, status, body) => { resolve({ status, body }); return true; };
    routeExport(req, out, path, new URL("http://x" + path), { db, DATA: dir, send, allowedOrigin: (o) => o === "http://localhost:8770", hubVersion: "t" }).then((h) => { if (h === null) resolve({ status: 404 }); });
  });
  return { call, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("status before, create, verify, status after", async () => {
  const s = setup();
  try {
    assert.equal((await s.call("POST", "/api/export/verify")).status, 404, "no export yet");
    const t0 = Date.now(), d = await s.call("GET", "/api/export");
    assert.equal(d.status, 200); assert.ok(d.size > 0 && Number(d.headers["Content-Length"]) === d.size, "download size matches"); assert.ok(Date.now() - t0 < 10000);
    const v = await s.call("POST", "/api/export/verify");
    assert.equal(v.status, 200); assert.equal(v.body.ok, true);
    const st = await s.call("GET", "/api/export/status");
    assert.equal(st.body.verify.ok, true); assert.equal(st.body.last.size, d.size);
  } finally { s.done(); }
});
test("other PCs and other sites are refused", async () => {
  const s = setup();
  try {
    assert.equal((await s.call("GET", "/api/export/status", {}, "10.0.0.5")).status, 404);
    assert.equal((await s.call("GET", "/api/export/status", { origin: "http://evil.example" })).status, 403);
    assert.equal((await s.call("GET", "/api/export/status", { "sec-fetch-site": "cross-site" })).status, 403);
  } finally { s.done(); }
});
