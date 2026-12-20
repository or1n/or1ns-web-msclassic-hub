import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { filterRoutes } from "./routes-filters.mjs";
import { createFilterStore } from "./lib/saved-filters.mjs";

function call(store, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    filterRoutes.dispatch(req, {}, u.pathname, { store, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
const mem = () => { const m = new Map(); return createFilterStore({ get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, { value: v, updated_at: "t" }) }); };

test("saved filters are stored per profile and cleaned on the server", async () => {
  const st = mem();
  assert.deepEqual((await call(st, "GET", "/api/saved-filters")).body.saved, []);
  const r = await call(st, "PUT", "/api/saved-filters", { saved: [
    { name: " Lucky gloves ", filter: { join: "any", rules: [{ stat: "luk", op: ">=", value: "5" }, { stat: "bogus", op: ">=", value: 1 }, { stat: "dex", op: "DROP", value: 1 }] } },
    { name: "empty", filter: { rules: [] } }, { name: "", filter: { rules: [{ stat: "luk", op: ">=", value: 1 }] } }, "junk"] });
  assert.equal(r.status, 400);   // "junk" is not an object
  const ok = await call(st, "PUT", "/api/saved-filters", { saved: [
    { name: " Lucky gloves ", filter: { join: "any", rules: [{ stat: "luk", op: ">=", value: "5" }, { stat: "bogus", op: ">=", value: 1 }, { stat: "dex", op: "DROP", value: 1 }] } },
    { name: "empty", filter: { rules: [] } }, { name: "", filter: { rules: [{ stat: "luk", op: ">=", value: 1 }] } }] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.saved, [{ name: "Lucky gloves", filter: { join: "any", rules: [{ stat: "luk", op: ">=", value: 5 }] } }]);
  assert.equal((await call(st, "GET", "/api/saved-filters")).body.saved.length, 1);
  assert.deepEqual((await call(st, "GET", "/api/saved-filters?profile=other")).body.saved, []);   // another profile never sees it
});

test("a bad profile, too many filters and a bad body are refused", async () => {
  const st = mem();
  assert.equal((await call(st, "GET", "/api/saved-filters?profile=Bad%20Name!")).status, 400);
  assert.equal((await call(st, "PUT", "/api/saved-filters", { profile: "a/b", saved: [] })).status, 400);
  const many = Array.from({ length: 51 }, (_, i) => ({ name: "f" + i, filter: { rules: [{ stat: "luk", op: ">=", value: i }] } }));
  assert.equal((await call(st, "PUT", "/api/saved-filters", { saved: many })).status, 400);
  assert.equal((await call(st, "PUT", "/api/saved-filters", { saved: "x" })).status, 400);
});
