import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { marketGetRoutes } from "./routes-market-read.mjs";

function get(db, path) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from([]), { method: "GET", url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    marketGetRoutes.dispatch(req, {}, u.pathname, { db, DATA: ".", send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
const fresh = () => { const db = new DatabaseSync(":memory:"); for (const m of ALL_MIGRATIONS) db.exec(typeof m === "string" ? m : m.sql || ""); return db; };

test("math-panel: the static panels come back as data with sections", async () => {
  const db = fresh();
  assert.equal((await get(db, "/api/math-panel/potions")).status, 404, "Potion Market is archived: no panel");
  for (const id of ["sin", "nx"]) {
    const r = await get(db, "/api/math-panel/" + id);
    assert.equal(r.status, 200);
    assert.ok(typeof r.body.intro === "string" && r.body.sections.length > 0 && r.body.sections[0].items.length > 0);
  }
});
test("math-panel: an unknown id is 404 and nothing else is read", async () => {
  const r = await get(fresh(), "/api/math-panel/constructor");
  assert.equal(r.status, 404);
  assert.equal((await get(fresh(), "/api/math-panel/..%2Fx")).status, 404);
});
