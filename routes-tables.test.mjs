import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { tableRoutes, variantStat, citizenTables } from "./routes-tables.mjs";

function call(method, path, body, DATA = ".") {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    tableRoutes.dispatch(req, {}, u.pathname, { DATA, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}

test("citizen tables: ten grades, a discount for each grade 0 to 10", async () => {
  const r = await call("GET", "/api/citizen-tables");
  assert.equal(r.status, 200);
  assert.equal(r.body.gradeNames.length, 10);
  assert.deepEqual([r.body.discounts[0], r.body.discounts[4], r.body.discounts[10]], [0, 11, 25]);
  assert.deepEqual(r.body.towns, citizenTables().towns);
});
test("jobs: no parked 3rd job is offered", async () => {
  const { jobs } = (await call("GET", "/api/job-names")).body;
  assert.ok(jobs.includes("Beginner") && jobs.includes("Fighter") && !jobs.includes("Crusader"));
});
test("npc prices: rank items need the town and the grade; the grade's discount is applied", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "npc-")); mkdirSync(join(DATA, "reference"));
  writeFileSync(join(DATA, "reference", "npc-shops.json"), JSON.stringify({ shops: [{ active: true, title: "S", town: "Kerning City", items: [{ name: "Plain", price: 100 }, { name: "Ranked", price: 1000, rank: "Recognized Guest" }] }] }));
  const ok = (await call("GET", "/api/npc-prices?town=Kerning%20City&grade=4", null, DATA)).body.prices;
  assert.equal(ok.plain.price, 100); assert.equal(ok.ranked.price, 890);
  const low = (await call("GET", "/api/npc-prices?town=Kerning%20City&grade=2", null, DATA)).body.prices;
  assert.equal(low.ranked, undefined);
});
test("variants routes: a bad body is 400, a book with no scrolls returns finite buy prices", async () => {
  assert.equal((await call("POST", "/api/variants/routes", { stats: [] })).status, 400);
  const book = { slots: 7, base: 20, variants: [{ g: 21, delta: 1, label: "above average", price: 5000, asks: 4, sold: 1 }], scrolled: [] };
  const r = await call("POST", "/api/variants/routes", { stats: [{ stat: "watk", book, scrolls: [], asks: [], sold: [] }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.stats[0].routes[0].buy, 5000);
  assert.equal(r.body.stats[0].reach, null);
  assert.deepEqual(variantStat({ stat: "watk", book }).routes[0].buy, 5000);
});
