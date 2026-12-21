import test from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { hotkeyRoutes } from "./routes-hotkeys.mjs";

function call(method, path, body) {
  return new Promise((resolve) => {
    const u = new URL("http://x" + path), out = {};
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: path, headers: {} });
    const send = (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); };
    hotkeyRoutes.dispatch(req, {}, u.pathname, { db: null, DATA: ".", send, url: u }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
test("GET gives the defaults and the action list", async () => {
  const r = await call("GET", "/api/hotkeys?profile=zz-test-none");
  assert.equal(r.status, 200); assert.equal(r.body.keys.reset, "Ctrl+Shift+R"); assert.equal(r.body.actions.length, 3);
});
test("POST refuses bad bodies", async () => {
  assert.equal((await call("POST", "/api/hotkeys", { reset: "Ctrl+V" })).status, 400);
  assert.equal((await call("POST", "/api/hotkeys", { reset: "Ctrl+Shift+P" })).status, 400);
  assert.equal((await call("POST", "/api/hotkeys", { jump: "F1" })).status, 400);
});
