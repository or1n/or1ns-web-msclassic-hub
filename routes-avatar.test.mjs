// The avatar routes: strict inputs, picture and not-extracted answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { addAvatarRoutes, idIn, lookQuery, MAX_ITEMS } from "./routes-avatar.mjs";

const q = (s) => lookQuery(new URLSearchParams(s));

test("only whole game ids in range pass", () => {
  assert.equal(idIn("2000", "skin"), 2000);
  for (const bad of ["", "2000.5", "-2000", "2e3", " 2000", "../2000", "1999", "2100", null]) assert.equal(idIn(bad, "skin"), null, String(bad));
  assert.deepEqual(q("skin=2001&hair=30020&face=20000&items=1002001,1472000"), { skin: 2001, hair: 30020, face: 20000, items: [1002001, 1472000] });
  assert.deepEqual(q(""), { skin: 2000, hair: 30000, face: 20000, items: [] });
  for (const bad of ["skin=1", "hair=abc", "face=30000", "items=1,2", "items=1002001,,", "items=../x", "file=x", "skin=2000&skin=2001", "items=" + Array(MAX_ITEMS + 1).fill(1002001).join()]) assert.ok("error" in q(bad), bad);
});

test("routes answer 400 for bad input and 404 before the extract exists", async () => {
  const dir = await mkdtemp(join(tmpdir(), "avatar-route-"));
  const table = addAvatarRoutes(createRouteTable());
  const call = async (url) => {
    let answer = null;
    const req = { method: "GET", url, headers: {} };
    const handled = await table.dispatch(req, { setHeader() {} }, url.split("?")[0], { DATA: dir, send: (rq, rs, status, body) => { answer = { status, body }; } });
    return handled ? answer : null;
  };
  try {
    assert.equal((await call("/api/avatar/look?items=nope")).status, 400);
    assert.equal((await call("/api/avatar/part/123")).status, 400);
    assert.equal((await call("/api/avatar/part/..%2F..")).status, 400);
    assert.equal((await call("/api/avatar/look?skin=2000")).status, 404);
    assert.equal((await call("/api/avatar/part/30000")).status, 404);
    assert.deepEqual((await call("/api/avatar/looks")).body, { available: false, skins: [], hair: [], face: [] });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
