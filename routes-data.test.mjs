import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dataGetRoutes } from "./routes-data.mjs";

const call = (DATA, path) => new Promise((resolve) => {
  const req = { method: "GET", url: path, headers: {} };
  const send = (_q, _r, status, body) => resolve({ status, body });
  dataGetRoutes.dispatch(req, {}, path, { send, DATA, db: null }).then((h) => { if (!h) resolve({ status: 404, unrouted: true }); });
});

test("reference read routes: 404 with a hint when the file is missing, the file when present", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "hub-data-"));
  try {
    for (const [path, file] of [["/api/looks-catalog", "looks-catalog.json"], ["/api/looks-available", "looks-available.json"], ["/api/crate-index", "crate-index.json"], ["/api/npc-shops", "npc-shops.json"]]) {
      const miss = await call(DATA, path);
      assert.equal(miss.status, 404, path);
      assert.ok(/no /.test(miss.body.error), path);
      mkdirSync(join(DATA, "reference"), { recursive: true });
      writeFileSync(join(DATA, "reference", file), JSON.stringify({ ok: path }));
      const hit = await call(DATA, path);
      assert.equal(hit.status, 200, path);
      assert.deepEqual(hit.body, { ok: path });
    }
  } finally { rmSync(DATA, { recursive: true, force: true }); }
});

test("the table lists its routes for the API docs", () => {
  const paths = dataGetRoutes.list().map((r) => r.path);
  for (const p of ["/api/crates", "/api/coverage", "/api/buffs", "/api/crafting"]) assert.ok(paths.includes(p), p);
});

test("market read routes are in a table too", async () => {
  const { marketGetRoutes } = await import("./routes-market.mjs");
  const paths = marketGetRoutes.list().map((r) => r.path);
  for (const p of ["/api/listings", "/api/history", "/api/inflation", "/api/prefs"]) assert.ok(paths.includes(p), p);
});

test("write routes sit in tables with their body limit documented", async () => {
  const { dataPostRoutes } = await import("./routes-data.mjs");
  const { marketPostRoutes } = await import("./routes-market.mjs");
  assert.ok(dataPostRoutes.list().every((r) => r.limit > 0));
  assert.ok(marketPostRoutes.list().some((r) => r.path === "/api/sales"));
  assert.ok(dataPostRoutes.list().some((r) => r.path === "/api/overlay/live"));
});
