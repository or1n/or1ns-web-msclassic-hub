import { test } from "node:test";
import assert from "node:assert/strict";
import { docFromAppstate } from "./prefs-migrate.mjs";
import { createPrefDocs } from "./prefs-doc.mjs";

test("single-key apps keep the whole saved object", () => {
  const st = { "sin-builder.state.v3": JSON.stringify({ character: { level: 48 }, builds: [1, 2] }), other: "x" };
  assert.deepEqual(docFromAppstate("sin-builder", st), { character: { level: 48 }, builds: [1, 2] });
  assert.equal(docFromAppstate("scroll-lab", st), null, "no key, no document");
});
test("market takes every compass.* key, parsed, and nothing else", () => {
  const st = { "compass.mode": '"baskets"', "compass.price": '{"lo":1,"hi":0}', "compass.bad": "{oops", "sin-builder.x": "1" };
  assert.deepEqual(docFromAppstate("market", st), { "compass.mode": "baskets", "compass.price": { lo: 1, hi: 0 } });
  assert.equal(docFromAppstate("market", {}), null);
});
test("unknown app, junk and arrays give null", () => {
  assert.equal(docFromAppstate("nope", { a: "1" }), null);
  assert.equal(docFromAppstate("sin-builder", { "sin-builder.state.v3": "[1]" }), null);
  assert.equal(docFromAppstate("sin-builder", null), null);
});
test("a migrated document loses to a newer edit and is lossless on read-back", () => {
  const m = new Map(), d = createPrefDocs({ get: (k) => m.get(k) || null, set: (k, value, updated_at) => m.set(k, { value, updated_at }) });
  const doc = docFromAppstate("market", { "compass.mode": '"runs"' });
  assert.equal(d.write("default", "market", { doc, updated_at: "2026-12-12T20:00:00Z" }).status, 200);
  assert.deepEqual(d.read("default", "market").doc, doc);
  assert.equal(d.write("default", "market", { doc: { "compass.mode": "groups" }, updated_at: "2026-12-18T00:00:00Z" }).status, 200);
});
