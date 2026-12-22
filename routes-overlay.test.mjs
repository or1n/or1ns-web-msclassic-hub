// /api/overlay: the one overlay config (shared design, parts, parse rate); an old overlay.json with two designs is read without loss. Temp folder only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { dataRoutes } from "./routes-data.mjs";

const call = (DATA, method, body, url = "/api/overlay") => new Promise((resolve) => {
  const raw = body === undefined ? "" : JSON.stringify(body), req = Object.assign(Readable.from([Buffer.from(raw)]), { method, url, headers: {} });
  const send = (_q, _r, status, b) => resolve({ status, body: typeof b === "string" ? JSON.parse(b) : b });
  dataRoutes.dispatch(req, {}, "/api/overlay", { send, DATA, db: null }).then((h) => { if (!h) resolve({ status: 404 }); });
});

test("GET: nothing saved gives the defaults; an old two-design file keeps both", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-overlay-"));
  try {
    const none = await call(DATA, "GET");
    assert.equal(none.status, 200); assert.equal(none.body.v, 4); assert.equal(none.body.parseFps, 0); assert.equal(none.body.design, null);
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
    assert.equal(r.body.parseFps, 30);
    const file = JSON.parse(readFileSync(join(DATA, "overlay.json"), "utf8"));
    assert.equal(file.design.text, "a"); assert.equal(file.parts.buffs.on, false); assert.equal(file.v, 4);
    assert.equal((await call(DATA, "POST", { hpmpDesign: { text: "z" } })).status, 200);
    assert.equal((await call(DATA, "GET")).body.design.text, "z");
    assert.equal((await call(DATA, "POST", { nothing: 1 })).status, 400);
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});

test("v4: rev 409, ?v=3 and ?v=2 readers, 400 junk, newer file 422", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-overlay-"));
  try {
    const g = (await call(DATA, "GET")).body;
    const doc = { ...g, elements: [{ id: "low-hp", kind: "alert", trigger: { source: "hp", when: "below", pct: 25 } }] };
    const ok = await call(DATA, "POST", doc); assert.equal(ok.status, 200); assert.equal(ok.body.rev, 1);
    const stale = await call(DATA, "POST", doc); assert.equal(stale.status, 409); assert.equal(stale.body.current.rev, 1);
    assert.equal((await call(DATA, "POST", { ...doc, rev: 1, bogus: 1 })).status, 400);
    const now = (await call(DATA, "GET")).body; assert.equal(now.v, 4); assert.equal(now.elements[0].trigger.pct, 25); assert.equal(now.elements[0].trigger.hyst, 2);
    const v2 = (await call(DATA, "GET", undefined, "/api/overlay?v=2")).body; assert.equal(v2.v, 2); assert.ok(!("auras" in v2) && !("elements" in v2));
    const v3 = (await call(DATA, "GET", undefined, "/api/overlay?v=3")).body; assert.equal(v3.v, 3); assert.equal(v3.auras[0].kind, "hp"); assert.equal(v3.auras[0].trigger.pct, 25);
    const old = await call(DATA, "POST", { ...v3, rev: 1 }); assert.equal(old.status, 200); assert.equal(old.body.rev, 2);
    writeFileSync(join(DATA, "overlay.json"), JSON.stringify({ v: 9 }));
    assert.equal((await call(DATA, "GET")).status, 422); assert.equal((await call(DATA, "POST", { parseFps: 3 })).status, 422);
    assert.equal(JSON.parse(readFileSync(join(DATA, "overlay.json"), "utf8")).v, 9);
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});
