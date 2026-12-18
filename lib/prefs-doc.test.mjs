// Settings documents: version, size cap, newest-wins, legacy single-key import. In-memory store, never the user's prefs file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPrefDocs, DOC_MAX, cleanProfile } from "./prefs-doc.mjs";

const store = () => { const m = new Map(); return { get: (k) => m.get(k) || null, set: (k, value, updated_at) => m.set(k, { value, updated_at }), m }; };

test("write, read, etag changes, newest wins", () => {
  const s = store(), d = createPrefDocs({ get: s.get, set: s.set, now: () => Date.parse("2026-06-01T00:00:00Z") });
  assert.equal(d.read("default", "market").doc, null);
  const a = d.write("default", "market", { doc: { x: 1 }, updated_at: "2026-05-01T00:00:00Z" });
  assert.equal(a.status, 200);
  const e1 = d.read("default", "market").etag;
  assert.equal(d.write("default", "market", { doc: { x: 0 }, updated_at: "2026-04-01T00:00:00Z" }).status, 409, "older write refused");
  assert.equal(d.read("default", "market").doc.x, 1);
  assert.equal(d.write("default", "market", { doc: { x: 2 }, updated_at: "2026-05-02T00:00:00Z" }).status, 200);
  assert.notEqual(d.read("default", "market").etag, e1);
  assert.equal(d.write("other", "market", { doc: { y: 1 } }).status, 200);
  assert.equal(d.read("default", "market").doc.x, 2, "profiles are separate");
});

test("size cap, shape, version and future clocks", () => {
  const s = store(), d = createPrefDocs({ get: s.get, set: s.set, now: () => Date.parse("2026-06-01T00:00:00Z") });
  assert.equal(d.write("default", "market", { doc: { big: "x".repeat(DOC_MAX) } }).status, 413);
  assert.equal(d.write("default", "market", { doc: [1] }).status, 400);
  assert.equal(d.write("default", "market", { doc: {}, v: 99 }).status, 400);
  const r = d.write("default", "market", { doc: { a: 1 }, updated_at: "2999-01-01T00:00:00Z" });
  assert.equal(r.body.updated_at, "2026-06-01T00:00:00.000Z");
});

test("the old single-key value is served as the first document", () => {
  const s = store(); s.set("sinState", JSON.stringify({ level: 120 }), "2026-03-01T00:00:00.000Z");
  const d = createPrefDocs({ get: s.get, set: s.set });
  const r = d.read("default", "sin-builder");
  assert.equal(r.doc.level, 120); assert.equal(r.updated_at, "2026-03-01T00:00:00.000Z");
  assert.equal(d.read("alt", "sin-builder").doc, null);
});

test("profile names are checked", () => { assert.equal(cleanProfile("../x"), null); assert.equal(cleanProfile(""), "default"); assert.equal(cleanProfile("Main-1"), "main-1"); });
