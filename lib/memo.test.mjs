import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemo } from "./memo.mjs";

test("builds once inside the TTL, again after it", () => {
  let t = 0, n = 0; const m = createMemo({ now: () => t });
  const b = () => ({ n: ++n });
  m.get("k", { ttl: 100 }, b); m.get("k", { ttl: 100 }, b); assert.equal(n, 1);
  t = 150; m.get("k", { ttl: 100 }, b); assert.equal(n, 2);
});

test("a changed version key rebuilds; refresh forces a rebuild", () => {
  let v = 1, n = 0; const m = createMemo(); const b = () => ({ n: ++n });
  m.get("k", { version: () => v }, b); v = 2; m.get("k", { version: () => v }, b); assert.equal(n, 2);
  m.get("k", { version: () => v, refresh: true }, b); assert.equal(n, 3);
});

test("volatile fields stay out of the ETag", () => {
  const m = createMemo(); let i = 0;
  const a = m.get("k", { volatile: ["at"], refresh: true }, () => ({ at: ++i, x: 1 }));
  const b = m.get("k", { volatile: ["at"], refresh: true }, () => ({ at: ++i, x: 1 }));
  assert.equal(a.pre.tag, b.pre.tag);
  assert.equal(a, b, "same content keeps the same entry");
  const c = m.get("k", { volatile: ["at"], refresh: true }, () => ({ at: ++i, x: 2 }));
  assert.notEqual(c.pre.tag, a.pre.tag);
});

test("async builds are shared", async () => {
  const m = createMemo(); let n = 0;
  const b = async () => { n++; await new Promise((r) => setTimeout(r, 10)); return { ok: 1 }; };
  const [x, y] = await Promise.all([m.getAsync("k", {}, b), m.getAsync("k", {}, b)]);
  assert.equal(n, 1); assert.equal(x, y);
});
