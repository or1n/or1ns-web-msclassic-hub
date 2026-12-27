import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { ensureGameTables } from "./game-import.mjs";
import { importAreas, areaPage } from "./game-areas.mjs";
import { reachRows, areaRows } from "../tools/wz/game-rules.mjs";

const v = (x, y) => ({ _type: "Vector", x, y });

test("reach and hit area rows keep the box and drop animation nodes", () => {
  assert.deepEqual(reachRows("axe", { 0: { swingT1: { 2: {}, lt: v(-9, -8), rb: v(-1, 2) }, 1: { 0: {} } } }), [{ weapon: "axe", group: "0", action: "swingT1", lt: [-9, -8], rb: [-1, 2] }]);
  assert.deepEqual(areaRows("mob", 114, { 1: { hp: 70, lt: v(-5, -5), rb: v(5, 5), mob: {} } }), [{ source: "mob", id: 114, level: 1, lt: [-5, -5], rb: [5, 5], values: { hp: 70 } }]);
});

test("the four tables import twice to the same rows and page with search, category and caps", () => {
  const dir = mkdtempSync(join(tmpdir(), "areas-")), put = (n, d) => writeFileSync(join(dir, n + ".json"), JSON.stringify(d));
  put("life", { 100: { mobs: [[1, 10, 20, 3, 0, 40, 0], [1, 50, 20, 3, 40, 60, -1]], npcs: [[2, 1, 1, 1, 1, 1, 0]] } });
  put("reach", [{ weapon: "axe", group: "0", action: "swingT1", lt: [-99, -90], rb: [-51, 18] }]);
  put("hitareas", [{ source: "mob", id: 114, level: 1, lt: [-180, -180], rb: [180, 80], values: { hp: 70 } }]);
  put("looks", { hair: [{ id: 30000, name: "Toben Hair", gender: "male" }], face: [], skin: [], pools: { starter: [30000] } });
  const db = openDb(join(dir, "t.db"));
  ensureGameTables(db);
  const skills = [{ id: 1001002, name: "Slash Blast", levels: { 1: { range: 130 }, 2: {} } }], mobs = [{ id: 1, name: "Snail", skills: { 0: { skill: 114 } } }];
  const a = importAreas(db, dir, skills, mobs);
  assert.deepEqual(importAreas(db, dir, skills, mobs), a);
  assert.deepEqual(a, { spawns: 3, weapon_reach: 1, hit_areas: 2, looks: 1 });
  assert.equal(areaPage(db, "spawns", { cat: "mob", limit: 1 }).total, 2);
  assert.equal(areaPage(db, "spawns", { limit: 9999 }).rows.length, 3);
  assert.equal(areaPage(db, "reach", {}).rows[0].width, 48);
  assert.equal(areaPage(db, "hitareas", { q: "Snail" }).rows[0].height, 260);
  assert.equal(areaPage(db, "looks", { sort: "id; DROP TABLE x", q: "toben" }).rows[0].pools, "starter");
  db.close();
});
