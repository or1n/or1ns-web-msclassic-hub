// /api/overlay: the one overlay config (shared design, parts, parse rate); an old overlay.json with two designs is read without loss. Temp folder only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { dataRoutes } from "./routes-data.mjs";

const call = (DATA, method, body) => new Promise((resolve) => {
  const raw = body === undefined ? "" : JSON.stringify(body), req = Object.assign(Readable.from([Buffer.from(raw)]), { method, url: "/api/overlay", headers: {} });
  const send = (_q, _r, status, b) => resolve({ status, body: typeof b === "string" ? JSON.parse(b) : b });
  dataRoutes.dispatch(req, {}, "/api/overlay", { send, DATA, db: null }).then((h) => { if (!h) resolve({ status: 404 }); });
});

test("GET: nothing saved gives the defaults; an old two-design file keeps both", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-overlay-"));
  try {
    const none = await call(DATA, "GET");
    assert.equal(none.status, 200); assert.equal(none.body.parseFps, 5); assert.equal(none.body.design, null);
    writeFileSync(join(DATA, "overlay.json"), JSON.stringify({ design: { text: "buff" }, hpmpDesign: { text: "hp" } }));
    const old = await call(DATA, "GET");
    assert.equal(old.body.design.text, "buff"); assert.equal(old.body.legacy.hpmpDesign.text, "hp"); assert.ok(!("hpmpDesign" in old.body));
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});

test("POST: rate is clamped, parts and design are kept, junk is 400", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-overlay-"));
  try {
    assert.equal((await call(DATA, "POST", { design: { text: "a" } })).status, 200);
    const r = await call(DATA, "POST", { parseFps: 99, parts: { buffs: { on: false } } });
    assert.equal(r.body.parseFps, 10);
    const file = JSON.parse(readFileSync(join(DATA, "overlay.json"), "utf8"));
    assert.equal(file.design.text, "a"); assert.equal(file.parts.buffs.on, false); assert.equal(file.v, 2);
    assert.equal((await call(DATA, "POST", { hpmpDesign: { text: "z" } })).status, 200);
    assert.equal((await call(DATA, "GET")).body.design.text, "z");
    assert.equal((await call(DATA, "POST", { nothing: 1 })).status, 400);
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});
