import { test } from "node:test";
import assert from "node:assert/strict";
import { createOverlayStore } from "./overlay-store.mjs";

const doc = (rev = 0) => ({ v: 4, rev, elements: [{ id: "a1", name: "A", kind: "alert", place: { anchor: "top-right", dx: 0, dy: 0 } }] });
const res = (status, body) => ({ ok: status < 300, status, json: async () => body });
function mk(handler) { const calls = []; const s = createOverlayStore({ delayMs: 5, fetchFn: async (u, o) => { calls.push({ u, o }); return handler(u, o, calls.length); } }); return { s, calls }; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("load, edit, autosave posts the whole v3 document with its rev", async () => {
  const { s, calls } = mk((u, o) => (o ? res(200, { ok: true, rev: 1, updated_at: "t" }) : res(200, doc(0))));
  await s.load(); assert.equal(s.state.status, "saved");
  s.mutate("Move", (d) => { d.elements[0].place.dx = 5; }); await wait(40);
  const post = calls.find((c) => c.o); assert.equal(JSON.parse(post.o.body).elements[0].place.dx, 5); assert.equal(JSON.parse(post.o.body).rev, 0);
  assert.equal(s.doc.rev, 1); assert.equal(s.state.status, "saved");
});
test("409: the stored document replaces ours and the message says so", async () => {
  const d2 = doc(7); d2.elements[0].name = "Theirs";
  const { s } = mk((u, o) => (o ? res(409, { error: "stale", current: d2 }) : res(200, doc(0))));
  await s.load(); s.mutate("Edit", (d) => { d.elements[0].name = "Mine"; }); await wait(40);
  assert.equal(s.state.status, "conflict"); assert.equal(s.doc.elements[0].name, "Theirs"); assert.equal(s.doc.rev, 7); assert.match(s.state.msg, /another tab/);
});
test("undo and redo step through edits; the same label inside 800 ms is one step; bad input is clamped, not posted raw", async () => {
  const { s } = mk((u, o) => (o ? res(200, { ok: true, rev: 1 }) : res(200, doc(0))));
  await s.load(); s.mutate("Move", (d) => { d.elements[0].place.dx = 1; }); s.mutate("Move", (d) => { d.elements[0].place.dx = 2; });
  s.mutate("Move", (d) => { d.elements[0].place.dx = 99999; }); assert.equal(s.doc.elements[0].place.dx, 100);
  s.undo(); assert.equal(s.doc.elements[0].place.dx, 0); s.redo(); assert.equal(s.doc.elements[0].place.dx, 100);
});
test("a failed load or save is shown, not thrown", async () => {
  const a = mk(() => { throw new Error("down"); }); await a.s.load(); assert.equal(a.s.state.status, "error");
  const b = mk((u, o) => (o ? res(500, { error: "boom" }) : res(200, doc(0)))); await b.s.load(); b.s.mutate("x", (d) => { d.elements[0].name = "Z"; }); await wait(40); assert.match(b.s.state.msg, /500/);
});
test("undo keeps the stored rev (a restored old document must not trigger a 409)", async () => {
  const bodies = []; const { s } = mk((u, o) => { if (o) { bodies.push(JSON.parse(o.body)); return res(200, { ok: true, rev: bodies.length }); } return res(200, doc(0)); });
  await s.load(); s.mutate("Move", (d) => { d.elements[0].place.dx = 4; }); await wait(40); s.undo(); await wait(40);
  assert.equal(bodies.length, 2); assert.equal(bodies[1].rev, 1); assert.equal(bodies[1].elements[0].place.dx, 0);
});
