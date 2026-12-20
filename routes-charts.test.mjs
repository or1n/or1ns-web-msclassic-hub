import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { siteDataRoutes } from "./routes-sitedata.mjs";
import { jobOpenUrl } from "./routes-market-lib.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    siteDataRoutes.dispatch(req, {}, u.pathname, { db, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
function mk() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m27-item-chart-series")) db.exec(m.sql);
  db.prepare("INSERT INTO items VALUES (274,'Elixir')").run();
  db.prepare("INSERT INTO items VALUES (275,'Mana Elixir')").run();
  db.prepare("INSERT INTO items VALUES (5000001,'Hub only')").run();
  return db;
}
const chart = (extra = {}) => ({ lib: "chartjs", title: "Price", series: [{ name: "Median", points: [["2026-10-10", 849], ["2026-10-11", 900], ["2026-10-12", null]] }], ...extra });

test("m27 is a named migration with a backup", () => {
  const m = ALL_MIGRATIONS.find((x) => x.name === "m27-item-chart-series");
  assert.ok(m && m.backup === true);
  const db = new DatabaseSync(":memory:");
  db.exec(m.sql); db.exec(m.sql);   // idempotent
});
test("charts: stored per item, chart and series; the same points again are kept; changed points replace", async () => {
  const db = mk();
  const a = (await call(db, "POST", "/api/site/item-charts", { item: 274, charts: [chart()] })).body;
  assert.deepEqual([a.filed, a.kept, a.rejected, a.unmatched], [1, 0, 0, false]);
  const b = (await call(db, "POST", "/api/site/item-charts", { item: 274, charts: [chart()] })).body;
  assert.deepEqual([b.filed, b.kept], [0, 1]);
  await call(db, "POST", "/api/site/item-charts", { item: 274, charts: [chart({ series: [{ name: "Median", points: [["2026-10-10", 850], ["2026-10-11", 900]] }] })] });
  const g = (await call(db, "GET", "/api/site/item/274/charts")).body;
  assert.equal(g.charts.length, 1); assert.equal(g.charts[0].series[0].n, 2); assert.equal(g.charts[0].series[0].points[0][1], 850);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_chart_series").get().n, 1);
});
test("charts: unknown item unmatched, bad library / points / extra keys are dropped, caps hold", async () => {
  const db = mk();
  assert.equal((await call(db, "POST", "/api/site/item-charts", { item: 999, charts: [chart()] })).body.unmatched, true);
  const bad = { charts: [chart({ lib: "bogus" }), chart({ title: "T2", series: [{ name: "x", points: [[1, 2]] }] }), chart({ title: "T3", series: [{ name: "ok", points: [[1, 2], [2, "x"], [3, 4], { a: 1 }, [Infinity, 1], [5, 6]], secret: "no" }] })] };
  const r = (await call(db, "POST", "/api/site/item-charts", { item: 274, ...bad })).body;
  assert.equal(r.filed, 1); assert.equal(r.rejected, 2);
  const g = (await call(db, "GET", "/api/site/item/274/charts")).body.charts;
  assert.deepEqual(g[0].series[0].points, [[1, 2], [3, 4], [5, 6]]);
  const big = { item: 274, charts: [chart({ title: "Big", series: [{ name: "n", points: Array.from({ length: 5000 }, (_, i) => [i, i]) }] })] };
  assert.equal((await call(db, "POST", "/api/site/item-charts", big)).status, 200);
  assert.equal(db.prepare("SELECT n FROM item_chart_series WHERE chart_key = 'chartjs:big'").get().n, 1500);
  assert.equal((await call(db, "POST", "/api/site/item-charts", { item: 274, charts: "x" })).status, 400);
});
test("chart plan: items without a recent chart, never the hub's own ids", async () => {
  const db = mk();
  assert.deepEqual((await call(db, "GET", "/api/site/charts/plan")).body.ids, [274, 275]);
  await call(db, "POST", "/api/site/item-charts", { item: 274, charts: [chart()] });
  assert.deepEqual((await call(db, "GET", "/api/site/charts/plan?limit=5")).body.ids, [275]);
});
test("chart-data job opens only an https cozy.markets item page", () => {
  const u = jobOpenUrl({ id: "0123456789", kind: "chart-data", params: {} });
  assert.match(u, /^https:\/\/cozy\.markets\/items\/\d+#msc-job=0123456789$/);
});
