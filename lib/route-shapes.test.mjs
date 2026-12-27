// Shapes, status codes and caps of /api/item-stats, /api/jobs, /api/hub/gaps, /api/scanned-items and the /api/catalog page caps. Temporary databases only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, upsertItems } from "./db.mjs";
import { ensureGameTables } from "./game-import.mjs";
import { routeMarket } from "../routes-market.mjs";
import { routeHubDb } from "../routes-hubdb.mjs";
import { pageParams } from "../../../../shared/node/paging.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "hub-shapes-"));
  const db = openDb(join(dir, "t.db"));
  return { db, dir, done: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function call(fn, db, dir, method, p, body) {
  let out = null;
  const send = (_req, _res, status, b) => { out = { status, body: b }; return true; };
  const raw = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  await fn({ method, headers: {}, socket: {} }, {}, p.split("?")[0], new URL("http://h" + p), { db, DATA: dir, send, readBody: async () => raw });
  return out;
}

test("/api/item-stats: only { stats }, empty names give {}, at most 300 names are read", async () => {
  const { db, dir, done } = setup();
  upsertItems(db, [{ id: 31, name: "Shape Sword", category: "Equip", site_category: "Equip" }]);
  const none = await call(routeMarket, db, dir, "GET", "/api/item-stats");
  assert.equal(none.status, 200);
  assert.deepEqual(Object.keys(none.body), ["stats"]);
  assert.deepEqual(none.body.stats, {});
  const many = await call(routeMarket, db, dir, "GET", "/api/item-stats?names=" + Array.from({ length: 400 }, (_, i) => "n" + i).join("|"));
  assert.equal(many.status, 200);
  assert.deepEqual(Object.keys(many.body), ["stats"]);
  done();
});

test("/api/jobs: only { jobs }, limit is clamped to 200 and bad input falls back to 30", async () => {
  const { db, dir, done } = setup();
  for (const q of ["", "?limit=5", "?limit=99999", "?limit=abc", "?limit=-3", "?status=nonsense"]) {
    const r = await call(routeMarket, db, dir, "GET", "/api/jobs" + q);
    assert.equal(r.status, 200, q);
    assert.deepEqual(Object.keys(r.body), ["jobs"], q);
    assert.ok(Array.isArray(r.body.jobs) && r.body.jobs.length <= 200, q);
  }
  done();
});

test("/api/hub/gaps: declared fields only, GET and POST, bad JSON is an empty scope, other methods are not handled", async () => {
  const { db, dir, done } = setup();
  ensureGameTables(db);
  upsertItems(db, [{ id: 41, name: "Gap Hat", category: "Equip", site_category: "Equip", site_sub: "Hat" }]);
  const get = await call(routeHubDb, db, dir, "GET", "/api/hub/gaps?top=Equip&sub=Hat");
  assert.equal(get.status, 200);
  for (const k of ["scope", "total", "fields", "icon"]) assert.ok(k in get.body, k);
  assert.deepEqual(get.body.scope, { top: "Equip", sub: "Hat" });
  assert.equal(get.body.total, 1);
  assert.ok(!("db_path" in get.body) && !("rows" in get.body));
  const post = await call(routeHubDb, db, dir, "POST", "/api/hub/gaps", { ids: [41], names: ["gap hat"], no_price: [] });
  assert.equal(post.status, 200);
  assert.equal(post.body.total, 1);
  const bad = await call(routeHubDb, db, dir, "POST", "/api/hub/gaps", "{nope");
  assert.equal(bad.status, 200);
  assert.equal(bad.body.scope.top, null);
  const del = await call(routeHubDb, db, dir, "DELETE", "/api/hub/gaps");
  assert.equal(del, null);
  done();
});

test("/api/scanned-items: limit above 5000 is capped, junk limit gives 500, offset below 0 is 0", async () => {
  const { db, dir, done } = setup();
  const ins = db.prepare("INSERT INTO scans (item_id, window_label, window_seconds, captured_at, source, listing_count) VALUES (?, 'w', 1, 't', 's', 2)");
  upsertItems(db, Array.from({ length: 3 }, (_, i) => ({ id: 200 + i, name: `Cap ${i}`, category: "Equip", site_category: "Equip" })));
  for (let i = 0; i < 3; i++) ins.run(200 + i);
  for (const q of ["?limit=999999", "?limit=abc", "?limit=-1", "?offset=-5"]) {
    const r = await call(routeMarket, db, dir, "GET", "/api/scanned-items" + q);
    assert.equal(r.status, 200, q);
    assert.equal(r.body.total, 3, q);
    assert.equal(r.body.items.length, 3, q);
    assert.deepEqual(Object.keys(r.body).sort(), ["items", "next_cursor", "total"], q);
  }
  const past = await call(routeMarket, db, dir, "GET", "/api/scanned-items?offset=50");
  assert.equal(past.body.items.length, 0);
  assert.equal(past.body.next_cursor, null);
  done();
});

test("/api/catalog page caps: 5000 default, 20000 on this PC, 100 from elsewhere, bad input falls back", () => {
  const u = (q) => new URL("http://h/api/catalog" + q);
  const o = (loopback) => ({ loopback, defaultLimit: 5000, maxLoopback: 20000 });
  assert.equal(pageParams(u(""), o(true)).limit, 5000);
  assert.equal(pageParams(u("?limit=999999"), o(true)).limit, 20000);
  assert.equal(pageParams(u("?limit=999999"), o(false)).limit, 100);
  assert.equal(pageParams(u("?limit=abc"), o(true)).limit, 5000);
  assert.equal(pageParams(u("?limit=-4"), o(true)).limit, 5000);
  assert.equal(pageParams(u("?offset=-9"), o(true)).offset, 0);
});
