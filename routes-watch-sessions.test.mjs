import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./lib/db.mjs";
import { sessionRoutes } from "./routes-watch-sessions.mjs";

function call(db, method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    sessionRoutes.dispatch(req, {}, u.pathname, { db, DATA: ".", send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
test("session routes: start, reset, list, bad body", async () => {
  const db = new DatabaseSync(":memory:"); db.exec(ALL_MIGRATIONS.find((x) => x.name === "m28-mwatch-sessions").sql); ALL_MIGRATIONS.find((x) => x.name === "m29-mwatch-session-pause").run(db);
  assert.equal((await call(db, "POST", "/api/sessions/start", { mapId: 1, mapName: "Henesys" })).status, 200);
  assert.equal((await call(db, "POST", "/api/sessions/reset", {})).body.session.exp, 0);
  assert.equal((await call(db, "GET", "/api/sessions")).body.sessions.length, 1);
  assert.equal((await call(db, "POST", "/api/sessions/pause", {})).body.session.paused, true);
  const tk = await call(db, "POST", "/api/sessions/tick", { exp: 5 }); assert.equal(tk.body.paused, true); assert.equal(tk.body.session.exp, 0);
  assert.equal((await call(db, "GET", "/api/sessions")).body.sessions[0].paused, true);
  assert.equal((await call(db, "POST", "/api/sessions/resume", {})).body.session.paused, false);
  assert.equal((await call(db, "POST", "/api/sessions/tick", { exp: 1, drops: [{ itemId: 0, qty: 1 }] })).status, 400);
});
