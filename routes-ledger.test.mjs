import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { ledgerRoutes } from "./routes-ledger.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    ledgerRoutes.dispatch(req, {}, u.pathname, { db, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
function mk() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, category TEXT, usual INTEGER, game_id INTEGER, site_category TEXT)");
  for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m23-nx-ledger-days")) db.exec(m.sql);
  db.prepare("INSERT INTO items VALUES (1,'Pink Bean Hat','Cash',1000,111,NULL)").run();
  return db;
}

test("snapshot, item days, plan and value routes answer from the stored rows", async () => {
  const db = mk();
  assert.equal((await call(db, "POST", "/api/ledger/snapshot", {})).body.added, 1);
  const days = (await call(db, "GET", "/api/ledger/item/1")).body.days;
  assert.equal(days.length, 1); assert.equal(days[0].price, 1000);
  const plan = (await call(db, "GET", "/api/ledger/plan")).body;
  assert.ok(Array.isArray(plan.items));
  const v = (await call(db, "POST", "/api/ledger/value", { holdings: [{ name: "Pink Bean Hat", qty: 2 }] })).body;
  assert.equal(v.series.at(-1).value, 2000);
});

test("capture and value routes refuse bad bodies", async () => {
  const db = mk();
  assert.equal((await call(db, "POST", "/api/ledger/capture", { item: "x", days: [] })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/capture", { item: 1, days: "no" })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/capture", "{bad")).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/capture", { item: 1, days: new Array(401).fill({ day: "2026-10-07", price: 5 }) })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/capture", { item: 1, days: [{ day: "2026-10-07", price: 5 }] })).status, 200);
  assert.equal((await call(db, "POST", "/api/ledger/value", { holdings: [] })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/value", { holdings: [{ name: "x", qty: -1 }] })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/value", { holdings: [{ name: "x", qty: 1, since: "yesterday" }] })).status, 400);
  assert.equal((await call(db, "POST", "/api/ledger/capture", "x".repeat(70000))).status, 413);
});
