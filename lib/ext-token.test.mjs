import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createTokenStore, extTokenRefusal } from "./ext-token.mjs";
import { quarantine } from "./quarantine.mjs";

const dev = (n) => `device-${n}-0000`;
test("a device enrols, its token verifies, a wrong one does not, the file holds no token", () => {
  const dir = mkdtempSync(join(tmpdir(), "tok-")); const f = join(dir, "t.json");
  try {
    const s = createTokenStore(f), e = s.enrol(dev(1), "PC"); assert.ok(e.token && e.id);
    assert.equal(s.verify(e.token)?.id, e.id); assert.equal(s.verify("0".repeat(64)), null); assert.equal(s.verify(""), null); assert.equal(s.verify(undefined), null);
    assert.equal(readFileSync(f, "utf8").includes(e.token), false, "only the hash is stored");
    assert.equal(createTokenStore(f).verify(e.token)?.id, e.id, "kept across a restart");
    const again = s.enrol(dev(1), "PC"); assert.notEqual(again.token, e.token); assert.equal(s.verify(e.token), null, "a new enrolment rotates the token"); assert.equal(s.verify(again.token)?.id, e.id);
    assert.equal(s.enrol("x", "bad").error, "bad device id");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("revoke ends the token and the device cannot enrol again until it is allowed", () => {
  const dir = mkdtempSync(join(tmpdir(), "tok-")); const s = createTokenStore(join(dir, "t.json"));
  try {
    const e = s.enrol(dev(2), "PC"); assert.equal(s.revoke(e.id), true);
    assert.equal(s.verify(e.token), null); assert.equal(s.enrol(dev(2), "PC").revoked, true);
    assert.deepEqual(s.list().map((x) => [x.id, x.revoked]), [[e.id, true]]); assert.equal("hash" in s.list()[0], false);
    assert.equal(s.allow(dev(2)), true); assert.ok(s.enrol(dev(2), "PC").token); assert.equal(s.revoke("nope"), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("the refusal: extension writes need a token; reads, the enrolment, page writes and the off switch do not", () => {
  const dir = mkdtempSync(join(tmpdir(), "tok-")); const s = createTokenStore(join(dir, "t.json"));
  try {
    const e = s.enrol(dev(3), "PC"), ext = "chrome-extension://abc";
    const rq = (method, origin, token) => ({ method, headers: { ...(origin ? { origin } : {}), ...(token ? { "x-hub-token": token } : {}) } });
    assert.match(extTokenRefusal(rq("POST", ext), "/api/sales", s), /token/);
    assert.match(extTokenRefusal(rq("POST", ext, "f".repeat(64)), "/api/sales", s), /token/);
    assert.equal(extTokenRefusal(rq("POST", ext, e.token), "/api/sales", s), "");
    assert.equal(extTokenRefusal(rq("GET", ext), "/api/items", s), ""); assert.equal(extTokenRefusal(rq("POST", ext), "/api/ext/token", s), "");
    assert.equal(extTokenRefusal(rq("POST", "http://localhost:8770"), "/api/sales", s), "", "page writes are judged by the other guards");
    assert.equal(extTokenRefusal(rq("POST", ext), "/api/sales", s, { enabled: false }), "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("quarantine keeps the failed body in a file and only the newest 200", () => {
  const dir = mkdtempSync(join(tmpdir(), "qu-"));
  try {
    const n = quarantine(dir, { path: "/api/sales", error: "rows: must be a list", body: { item_id: 1, rows: "x" } });
    const j = JSON.parse(readFileSync(join(dir, n), "utf8")); assert.equal(j.path, "/api/sales"); assert.match(j.body_head, /"rows":"x"/);
    for (let i = 0; i < 205; i++) quarantine(dir, { path: "/api/x" + i, error: "e", body: {} });
    assert.ok(readdirSync(dir).length <= 200);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
