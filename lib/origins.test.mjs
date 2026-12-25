// CORS and write origins: suite pages and the extension only; the sites the extension reads are refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAllowedOrigin } from "./origins.mjs";
import { suiteOrigins } from "../../../../shared/node/suites.mjs";
import { makeSend, writeRefusal } from "../../../../shared/node/http.mjs";

const ID = "fnpfhjijmfndeijgpllfjjjoihepbcoi";
const allowed = createAllowedOrigin(new Set(["msclassic", "personal", "monoframe"].flatMap(suiteOrigins)), new Set([ID]));

test("suite pages and this extension are allowed", () => {
  for (const o of ["http://127.0.0.1:8770", "http://localhost:8770", "http://127.0.0.1:8780", `chrome-extension://${ID}`]) assert.equal(allowed(o), o, o);
});

test("the sites the extension reads, other extensions and other ports are refused", () => {
  const no = ["https://cozy.markets", "https://meso.watch", "https://meowdb.com", "https://cdn.meowdb.com", "https://kerning.gg", "https://msclassicfashion.com",
    "https://henesys.gg", "https://www.g2g.com", "https://www.nexon.com", "https://classicrank.com", "http://127.0.0.1:9999", "chrome-extension://abcdefghijklmnopabcdefghijklmnop", "null", ""];
  for (const o of no) assert.equal(allowed(o), null, o);
});

test("a refused origin gets no CORS header and may not write", () => {
  const send = makeSend({ allowOrigin: allowed });
  const answer = (/** @type {string} */ origin) => {
    let headers = {};
    const res = { headersSent: false, setHeader() {}, getHeader() { return undefined; }, hasHeader() { return false; }, writeHead(_s, h) { headers = h; }, end() {} };
    send({ method: "GET", headers: { origin } }, res, 200, { ok: true });
    return headers["Access-Control-Allow-Origin"];
  };
  assert.equal(answer("https://cozy.markets"), undefined);
  assert.equal(answer("http://127.0.0.1:8770"), "http://127.0.0.1:8770");
  assert.match(writeRefusal({ method: "POST", headers: { origin: "https://cozy.markets" } }, allowed), /refused/);
  assert.equal(writeRefusal({ method: "POST", headers: { origin: `chrome-extension://${ID}` } }, allowed), "");
});
