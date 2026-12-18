import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fingerprint, diffGame, noteRefused, refusedList, clearRefused, createGameWatch } from "./game-watch.mjs";

test("the fingerprint changes when a game file changes and never reads content", () => {
  const dir = mkdtempSync(join(tmpdir(), "gw-"));
  try {
    mkdirSync(join(dir, "Packs")); writeFileSync(join(dir, "a.wz"), "x"); writeFileSync(join(dir, "Packs", "b.ms"), "yy");
    const f1 = fingerprint(dir); assert.ok(f1 && f1.files === 2);
    assert.equal(fingerprint(dir).hash, f1.hash);
    writeFileSync(join(dir, "a.wz"), "xxx"); utimesSync(join(dir, "a.wz"), new Date(), new Date(Date.now() + 5000));
    assert.notEqual(fingerprint(dir).hash, f1.hash);
    assert.equal(fingerprint(join(dir, "missing")), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("diffGame lists new, edited and removed items with the edited fields", () => {
  const d = diffGame([{ id: 1, name: "A", stats: { x: 1 } }, { id: 2, name: "B" }, { id: 3, name: "C" }], [{ id: 1, name: "A", stats: { x: 2 } }, { id: 3, name: "C" }, { id: 4, name: "D" }]);
  assert.deepEqual(d.counts, { added: 1, changed: 1, removed: 1 });
  assert.deepEqual(d.changed[0], { id: 1, name: "A", fields: ["stats"] }); assert.equal(d.removed[0].id, 2); assert.equal(d.added[0].name, "D");
});
test("refused items are remembered once per name, and drop off when the game files have the name", () => {
  clearRefused();
  noteRefused({ id: 5, name: "Brand New Hat" }); noteRefused({ id: 5, name: "Brand New Hat (Alt)" }); noteRefused({ id: 6, name: "Other" });
  assert.equal(refusedList(null).length, 2);
  assert.equal(refusedList(null).find((x) => x.name === "Brand New Hat").n, 2);
  assert.deepEqual(refusedList(new Set(["brandnewhat"])).map((x) => x.name), ["Other"]);
  clearRefused(); assert.equal(refusedList(null).length, 0);
});
test("status: an update is announced when the game folder differs from the stamp of the last extract", () => {
  const root = mkdtempSync(join(tmpdir(), "gw2-")), game = join(root, "game"), data = join(root, "data");
  try {
    mkdirSync(game); mkdirSync(join(data, "game"), { recursive: true }); writeFileSync(join(game, "a.wz"), "1");
    writeFileSync(join(data, "game", "summary.json"), JSON.stringify({ generated: "2020-01-01T00:00:00Z", version: 779 }));
    const w = createGameWatch({ DATA: data, hubDir: root, gameDir: game, afterExtract() {} });
    assert.equal(w.status(null).update.available, true, "files newer than the extract, no stamp");
    writeFileSync(join(data, "game", "source-fingerprint.json"), JSON.stringify(fingerprint(game)));
    const w2 = createGameWatch({ DATA: data, hubDir: root, gameDir: game, afterExtract() {} });
    assert.equal(w2.status(null).update.available, false);
    assert.equal(w2.status(null).game.client_version, 779);
    assert.equal(createGameWatch({ DATA: data, hubDir: root, gameDir: join(root, "none"), afterExtract() {} }).startExtract().ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("classifyRefused: junk is not-item, current game files make the rest not-in-game, a changed game keeps them pending", async () => {
  const { classifyRefused } = await import("./game-watch.mjs");
  const list = [{ name: "members archive" }, { name: "Coke Earrings" }];
  const cur = classifyRefused(list, { updateAvailable: false, extractedAt: "2026-12-18T15:00:00Z" });
  assert.equal(cur.pending.length, 0); assert.equal(cur.ignored.get("membersarchive").class, "not-item"); assert.equal(cur.ignored.get("cokeearrings").class, "not-in-game");
  const stale = classifyRefused(list, { updateAvailable: true, extractedAt: "2026-12-18T15:00:00Z" });
  assert.deepEqual(stale.pending.map((x) => x.name), ["Coke Earrings"]);
});
test("triage: ignore, alias and undo are stored, validated and reversible", async () => {
  const root = mkdtempSync(join(tmpdir(), "gw3-")); mkdirSync(join(root, "game"), { recursive: true });
  try {
    const w = createGameWatch({ DATA: root, hubDir: root, gameDir: join(root, "none"), afterExtract() {} }), gn = (id) => (id === 7 ? "Real Hat" : null);
    assert.equal(w.triage({ kind: "alias", name: "Fake Hat", item_id: 99 }, gn).ok, false);
    assert.equal(w.triage({ kind: "alias", name: "Fake Hat", item_id: 7 }, gn).ok, true);
    assert.equal(w.triage({ kind: "ignore", name: "Odd Thing" }, gn).ok, true);
    await new Promise((r) => setTimeout(r, 200));
    const d = w.decisions(); assert.equal(d.aliases[0].game_name, "Real Hat"); assert.equal(d.ignored[0].reason, "not in game");
    assert.equal(w.triage({ kind: "undo", name: "Odd Thing" }, gn).ok, true); assert.equal(w.triage({ kind: "undo", name: "Odd Thing" }, gn).ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
