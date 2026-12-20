import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { trackerRoutes } from "./routes-trackers.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; if (status !== 200 && process.env.DBG) console.log(b); resolve(out); };
    trackerRoutes.dispatch(req, {}, u.pathname, { db, send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
test("map time adds up per day and reads back", async () => {
  const db = new DatabaseSync(":memory:"); for (const m of ALL_MIGRATIONS.filter((x) => x.name === "m22-watch-map-time" || x.name === "m26-rename-mwatch-map-time")) { db.exec(m.sql); m.run?.(db); }
  assert.equal((await call(db, "POST", "/api/watch/map-time", { profile: "main", maps: [{ id: 5, seconds: 30 }] })).status, 200);
  await call(db, "POST", "/api/watch/map-time", { profile: "main", maps: [{ id: 5, seconds: 20 }, { id: 6, seconds: 10 }] });
  const r = await call(db, "GET", "/api/watch/map-time?profile=main");
  assert.deepEqual(r.body.maps, [{ id: 5, seconds: 50 }, { id: 6, seconds: 10 }]);
  assert.equal((await call(db, "POST", "/api/watch/map-time", { profile: "Bad Name", maps: [{ id: 1, seconds: 1 }] })).status, 400);
  assert.equal((await call(db, "POST", "/api/watch/map-time", { profile: "main", maps: [{ id: 1, seconds: 99999 }] })).status, 400);
});
