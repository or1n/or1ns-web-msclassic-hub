// T17: the market and data routes moved from `if` checks onto route tables keep their answers. Temporary databases only; nothing here
// writes outside the temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { routeMarket } from "../routes-market.mjs";
import { routeData } from "../routes-data.mjs";

async function call(route, ctx, method, p, raw) {
  let out = null;
  const send = (_q, _r, status, body) => { out = { status, body }; return true; };
  const req = { method, url: p, headers: {} }, path = p.split("?")[0], readBody = async () => raw ?? "";
  if (route === routeMarket) await routeMarket(req, {}, path, new URL("http://h" + p), { ...ctx, send, readBody });
  else await routeData(req, { setHeader() {} }, path, { ...ctx, send, readBody });
  return out;
}

test("moved routes give the same refusals and answers as the old if checks", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-moved-")), db = openDb(join(DATA, "t.db")), ctx = { db, DATA };
  try {
    const cases = [
      ["/api/megaphone/feed", "expected { world?, rows: [...] }"], ["/api/pace", "host and kind (ok, limit, error) required"], ["/api/source-state", "source and status required"],
    ];
    for (const [path, error] of cases) for (const raw of ["", "not json", "7", "{}"]) {
      assert.deepEqual(await call(routeMarket, ctx, "POST", path, raw), { status: 400, body: { error } }, `${path} with ${JSON.stringify(raw)}`);
    }
    assert.deepEqual(await call(routeMarket, ctx, "GET", "/api/appstate"), { status: 400, body: { error: "app required" } });
    assert.deepEqual(await call(routeMarket, ctx, "GET", "/api/source-state"), { status: 400, body: { error: "source required" } });
    assert.equal((await call(routeData, ctx, "GET", "/api/reference/none/page")).status, 404);
    assert.equal((await call(routeData, ctx, "GET", "/api/fashion")).status, 404);
    assert.equal((await call(routeData, ctx, "GET", "/api/crate-queue")).status, 404);
    assert.equal((await call(routeData, ctx, "GET", "/api/aliases")).status, 200);
    assert.equal((await call(routeData, ctx, "POST", "/api/aliases/rebuild", "not json")).status, 200);   // takes no body: whatever is sent is ignored
  } finally { db.close(); rmSync(DATA, { recursive: true, force: true }); }
});
