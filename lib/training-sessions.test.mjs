import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ALL_MIGRATIONS } from "./db.mjs";
import * as T from "./training-sessions.mjs";
import { normalizeAlerts, restoreItems } from "../../maple-watch/formulas/vitals-alert.mjs";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mk = () => { const db = new DatabaseSync(":memory:"); db.exec("PRAGMA foreign_keys = ON"); const m = ALL_MIGRATIONS.find((x) => x.name === "m28-mwatch-sessions"); db.exec(m.sql); const p = ALL_MIGRATIONS.find((x) => x.name === "m29-mwatch-session-pause"); p.run(db); p.run(db); return db; };
const H = 3600_000;
test("session: start, tick, rate, reset, stop, per map", () => {
  const db = mk(), t0 = Date.UTC(2026, 0, 1);
  const a = T.start(db, "main", { mapId: 100, mapName: "Ant Tunnel" }, t0);
  T.tick(db, "main", { exp: 5000, drops: [{ itemId: 4000000, qty: 3 }, { itemId: 4000000, qty: 2 }] }, t0 + H / 2);
  const mid = T.get(db, a.id, t0 + H / 2);
  assert.equal(mid.expPerHour, 10000); assert.deepEqual(mid.drops, [{ itemId: 4000000, qty: 5 }]);
  const r = T.reset(db, "main", t0 + H / 2);
  assert.equal(r.exp, 0); assert.equal(r.seconds, 0); assert.equal(r.expPerHour, 0); assert.deepEqual(r.drops, []); assert.equal(r.resets, 1);
  T.tick(db, "main", { exp: 1000 }, t0 + H);
  const s = T.stop(db, "main", t0 + H); assert.equal(s.expPerHour, 2000); assert.equal(T.active(db, "main"), null);
  T.start(db, "main", { mapId: 100, mapName: "Ant Tunnel" }, t0 + 2 * H); T.start(db, "main", { mapId: 200, mapName: "Other" }, t0 + 3 * H);
  assert.equal(T.list(db, "main", {}, t0 + 4 * H).length, 3); assert.equal(T.list(db, "main", { mapId: 200 }, t0 + 4 * H).length, 1);
  const maps = T.byMap(db, "main", t0 + 4 * H); assert.equal(maps.find((m) => m.mapId === 100).sessions, 2);
});
test("alert config is bounded; restore items come from game data", async () => {
  const c = normalizeAlerts({ hp: { on: true, below: 500, itemId: 2000000, key: "<b>Z</b>" }, mp: { below: "x" } });
  assert.equal(c.hp.below, 99); assert.equal(c.hp.icon, "/data/icons/game/2000000.png"); assert.equal(c.hp.key, "bZ/b"); assert.equal(c.mp.on, false); assert.equal(c.mp.below, 20);
  const d = mkdtempSync(join(tmpdir(), "mw-")); mkdirSync(join(d, "game"));
  writeFileSync(join(d, "game", "items.json"), JSON.stringify([{ id: 1, name: "Red Potion", kind: "Consume", spec: { hp: 100 } }, { id: 2, name: "Blue", kind: "Consume", spec: { mp: 50 } }, { id: 3, name: "Sword", kind: "Equip", spec: { hp: 1 } }]));
  assert.deepEqual((await restoreItems(d, { kind: "mp" })).map((x) => x.id), [2]); assert.equal((await restoreItems(d, {})).length, 2);
});

test("pause: paused time is left out, ticks ignored, resume continues, reset clears it", () => {
  const db = mk(), t0 = Date.parse("2026-01-01T00:00:00Z");
  T.start(db, "main", { mapId: 1, mapName: "A" }, t0);
  T.tick(db, "main", { exp: 1000 }, t0 + H / 2);
  const p = T.pause(db, "main", t0 + H / 2); assert.equal(p.paused, true);
  assert.equal(T.pause(db, "main", t0 + H / 2 + 1000).pausedSeconds, 1);   // twice: harmless, same pause
  const t = T.tick(db, "main", { exp: 99999, drops: [{ itemId: 5, qty: 1 }] }, t0 + H); assert.equal(t.exp, 1000); assert.deepEqual(t.drops, []);
  assert.equal(T.get(db, T.active(db, "main").id, t0 + 2 * H).seconds, 1800);   // frozen while paused
  const r = T.resume(db, "main", t0 + 2 * H); assert.equal(r.paused, false); assert.equal(r.pausedSeconds, 5400); assert.equal(r.seconds, 1800);
  assert.equal(T.resume(db, "main", t0 + 2 * H).pausedSeconds, 5400);   // not paused: harmless
  const c = T.tick(db, "main", { exp: 1000 }, t0 + 2 * H + H / 2); assert.equal(c.exp, 2000); assert.equal(c.seconds, 3600); assert.equal(c.expPerHour, 2000);
  T.pause(db, "main", t0 + 3 * H); const z = T.reset(db, "main", t0 + 3 * H + 1000);
  assert.equal(z.pausedSeconds, 0); assert.equal(z.seconds, 0); assert.equal(z.paused, true);
  const s = T.stop(db, "main", t0 + 4 * H); assert.equal(s.paused, false); assert.equal(s.seconds, 0);
  assert.equal(T.pause(db, "main", t0), null);
});
