import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { siteDataRoutes } from "./routes-sitedata.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    siteDataRoutes.dispatch(req, {}, u.pathname, { db, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
function mk() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m25-site-data")) db.exec(m.sql);
  db.prepare("INSERT INTO items VALUES (274,'Elixir')").run();
  return db;
}

test("item sources: stored per item, replaced by the newest list, unknown item unmatched, bad rows rejected", async () => {
  const db = mk();
  const body = { item: 274, sources: [{ kind: "monster", ref: "700000", name: "Mushmom", level: 40, maps: [{ name: "A", region: "B" }], score: 3 }, { kind: "bogus", ref: "1", name: "x" }, { kind: "quest", ref: "", name: "q" }] };
  const r = (await call(db, "POST", "/api/site/item-sources", body)).body;
  assert.equal(r.filed, 1); assert.equal(r.rejected, 2);
  await call(db, "POST", "/api/site/item-sources", { item: 274, sources: [{ kind: "monster", ref: "700005", name: "Balrog" }] });
  const g = (await call(db, "GET", "/api/site/item/274")).body;
  assert.deepEqual(g.sources.filter((x) => x.kind === "monster").map((x) => x.ref), ["700005"]);
  assert.equal((await call(db, "POST", "/api/site/item-sources", { item: 999, sources: [] })).body.unmatched, true);
});
test("item history: valid days only, the newest read of a day replaces the older", async () => {
  const db = mk();
  const days = [{ day: "2026-10-10", sales: 5, volume: 12, listings: 9, low: 899, listed_median: 1116, sold_median: 849, usual: 849 }, { day: "2025-01-01", sales: 1 }, { day: "bad" }, { day: "2026-10-10", sales: 9 }];
  const r = (await call(db, "POST", "/api/site/item-history", { item: 274, days })).body;
  assert.equal(r.filed, 1); assert.equal(r.rejected, 3);
  await call(db, "POST", "/api/site/item-history", { item: 274, days: [{ day: "2026-10-10", sales: 7, usual: 850 }] });
  const h = (await call(db, "GET", "/api/site/item/274")).body.history;
  assert.equal(h.length, 1); assert.equal(h[0].sales, 7);
});
test("deals and shops: no names stored, repeats kept once, unknown items counted", async () => {
  const db = mk();
  const row = { item: 274, price: 1999, usual: 72200, pct_below: 97, channel: 14, room: 14, tags: ["DEX +1"], seller: "SomeoneReal", shop_title: "Real title" };
  const a = (await call(db, "POST", "/api/site/deals", { rows: [row, row, { ...row, item: 5 }, { ...row, price: 0 }] })).body;
  assert.equal(a.filed, 1); assert.equal(a.kept, 1); assert.equal(a.unmatched, 1); assert.equal(a.rejected, 1);
  const s = (await call(db, "POST", "/api/site/shop", { channel: 25, room: 7, title: "T", owner: "O", rows: [{ item: 274, qty: 2, price: 90000, fm: 85000 }, { item: 274, qty: 2, price: 90000, fm: 85000 }] })).body;
  assert.equal(s.filed, 1); assert.equal(s.kept, 1);
  const dump = JSON.stringify(db.prepare("SELECT * FROM market_deals").all()) + JSON.stringify(db.prepare("SELECT * FROM shop_stock").all()) + JSON.stringify((await call(db, "GET", "/api/site/deals")).body);
  for (const w of ["SomeoneReal", "Real title", "\"T\"", "\"O\""]) assert.ok(!dump.includes(w), w);
  assert.equal((await call(db, "GET", "/api/site/deals")).body.rows[0].name, "Elixir");
  assert.deepEqual((await call(db, "GET", "/api/site/item/274")).body.stock, [{ qty: 2, price: 90000, fm: 85000, channel: 25, room: 7, day: new Date().toISOString().slice(0, 10) }]);
});
test("pulse is stored once per hour; bodies are checked and limited", async () => {
  const db = mk();
  const p = { listings: 1, shops: 2, sales: 3, deals: 4 };
  assert.equal((await call(db, "POST", "/api/site/pulse", p)).body.filed, 1);
  assert.equal((await call(db, "POST", "/api/site/pulse", p)).body.kept, 1);
  assert.equal((await call(db, "POST", "/api/site/pulse", { listings: "x" })).status, 400);
  assert.equal((await call(db, "POST", "/api/site/deals", { rows: "no" })).status, 400);
  assert.equal((await call(db, "POST", "/api/site/deals", { rows: new Array(201).fill({}) })).status, 400);
  assert.equal((await call(db, "POST", "/api/site/item-history", { item: "x", days: [] })).status, 400);
  assert.equal((await call(db, "POST", "/api/site/deals", "x".repeat(200000))).status, 413);
});
