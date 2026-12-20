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

test("item page (D6): declared fields, paged sources and history, deals without seller, 404 for an unknown item", async () => {
  const db = mk();
  db.exec("ALTER TABLE items ADD COLUMN category TEXT; ALTER TABLE items ADD COLUMN site_category TEXT; ALTER TABLE items ADD COLUMN site_sub TEXT; ALTER TABLE items ADD COLUMN level INTEGER; ALTER TABLE items ADD COLUMN job TEXT; ALTER TABLE items ADD COLUMN game_id INTEGER; ALTER TABLE items ADD COLUMN meowdb_id INTEGER; ALTER TABLE items ADD COLUMN icon_url TEXT; ALTER TABLE items ADD COLUMN usual INTEGER; ALTER TABLE items ADD COLUMN lowest INTEGER; ALTER TABLE items ADD COLUMN listings INTEGER; ALTER TABLE items ADD COLUMN last_scanned TEXT");
  db.prepare("UPDATE items SET game_id = 2000004, site_category = 'Use', site_sub = 'Potion', usual = 849 WHERE id = 274").run();
  const sources = Array.from({ length: 5 }, (_, i) => ({ kind: "monster", ref: String(700000 + i), name: "Mob " + i, level: 10 + i, score: 5 - i }));
  await call(db, "POST", "/api/site/item-sources", { item: 274, sources });
  await call(db, "POST", "/api/site/item-history", { item: 274, days: [{ day: "2026-10-10", sales: 5, usual: 849 }, { day: "2026-10-11", sales: 6, usual: 850 }] });
  await call(db, "POST", "/api/site/deals", { rows: [{ item: 274, price: 700, usual: 850, pct_below: 17.6, channel: 2, room: 3, tags: ["x"], seller: "SECRET" }] });
  const r = (await call(db, "GET", "/api/item-page/274?sources_limit=2&sources_offset=1&history_limit=1")).body;
  assert.equal(r.item.name, "Elixir"); assert.equal(r.item.icon, "/data/icons/game/2000004.png");
  assert.equal(r.sources.total, 5); assert.equal(r.sources.rows.length, 2); assert.equal(r.sources.rows[0].ref, "700001");
  assert.equal(r.history.total, 2); assert.equal(r.history.rows.length, 1); assert.equal(r.history.rows[0].day, "2026-10-11");
  assert.equal(r.deals.total, 1); assert.equal(JSON.stringify(r).includes("SECRET"), false);
  assert.equal((await call(db, "GET", "/api/item-page/999")).status, 404);
});

test("item page find: exact name, case-insensitive; unknown name is 404", async () => {
  const db = mk();
  db.exec("ALTER TABLE items ADD COLUMN game_id INTEGER");
  assert.equal((await call(db, "GET", "/api/item-page/find?name=elixir")).body.id, 274);
  assert.equal((await call(db, "GET", "/api/item-page/find?name=nothing")).status, 404);
  assert.equal((await call(db, "GET", "/api/item-page/find")).status, 404);
});

test("identity queue (E7d): read only, paged, empty before the layer exists", async () => {
  const db = mk();
  db.exec("CREATE TABLE item_canon (item_id INTEGER PRIMARY KEY, canon_id INTEGER, state TEXT NOT NULL, how TEXT, reason TEXT, candidates_json TEXT, resolved_at TEXT NOT NULL)");
  db.exec("INSERT INTO item_canon VALUES (274, NULL, 'ambiguous', NULL, 'male/female', '[1,2]', 'x')");
  const r = (await call(db, "GET", "/api/item-identity/unresolved?limit=5")).body;
  assert.equal(r.rows.length, 1); assert.deepEqual(r.rows[0].candidates, [1, 2]); assert.equal(r.rows[0].name, "Elixir");
});

test("item page stats (D6 fix): site stat lists flatten; a game stat map, null or a bare number never throws", async () => {
  const { statRows } = await import("./lib/item-page.mjs");
  assert.deepEqual(statRows(null), []);
  assert.deepEqual(statRows({ STR: 5, DEX: null, INT: [] }), []);
  const r = statRows({ STR: [{ value: 3, raw: "+3", source: "a", at: "t" }, null], LUK: 7 });
  assert.equal(r.length, 2); assert.equal(r[0].stat, "STR"); assert.equal(r[0].value, 3); assert.equal(r[1].value, null);
});
