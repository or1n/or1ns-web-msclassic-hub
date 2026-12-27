import test from "node:test";
import assert from "node:assert/strict";
import { lifeEntry, lookGender, lookRecords, lookPools } from "../tools/wz/game-rules.mjs";
import { looksCatalog, looksAvailable } from "./looks.mjs";

const game = {
  hair: lookRecords("hair", [30020, 30000, 31000], { 30000: { name: "Toben Hair" }, 30020: { name: "Unkempt Hair" }, 31000: { name: "Cutie Hair" } }),
  face: lookRecords("face", [20000], { 20000: { name: "Defiant Face" } }),
  pools: lookPools({ 0: { male: { hair: { 0: 30000, color: {} }, face: { 0: 20000 } } } }, { MaleHair: { 5150100: { 0: 30027 } }, FemaleHair: { 5150000: { 0: 31000 } } }),
};

test("spawn entries keep position, foothold, roam range and mobTime", () => {
  assert.deepEqual(lifeEntry({ type: "m", id: "100100", x: 5, y: 9, cy: 8, fh: 3, rx0: -1, rx1: 11 }), [100100, 5, 8, 3, -1, 11, 0]);
  assert.equal(lifeEntry({ type: "x" }), null);
});

test("looks come from the game: ids, genders, base colours and coupon pools", () => {
  assert.equal(lookGender("hair", 34020), "female");
  assert.deepEqual(game.pools, { starter: [20000, 30000], mystery: [31000], signature: [30020] });
});

test("the site file only adds what the client has not: periods and rates", () => {
  const cat = looksCatalog(game, { rows: [{ id: 30000, name: "old", tag: "Period 1", kind: "hair", gender: "female" }] });
  assert.deepEqual(cat.rows.find((r) => r.id === 30000), { id: 30000, name: "Toben Hair", tag: "Starter", kind: "hair", gender: "male" });
  assert.equal(cat.rows.length, 4);
  const av = looksAvailable(game, { rows: [{ kind: "hair", gender: "female", name: "Cutie", source: "mystery", period: 4, rate: 0.1 }, { kind: "hair", gender: "male", name: "Gone", source: "mystery", period: 1, rate: null }] });
  assert.equal(av.rows.find((r) => r.name === "Cutie").period, 4);
  assert.equal(av.rows.length, 5);
  assert.equal(looksCatalog(null, null), null);
});
