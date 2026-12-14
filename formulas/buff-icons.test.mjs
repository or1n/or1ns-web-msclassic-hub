import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decode } from "../tools/png.mjs";
import { buildBank, identify, identifyTracked, isThisBuff, renderLook, N } from "./buff-icons.mjs";
import { prepare, readCountdown, cellsFromRgb, digitCells } from "./countdown.mjs";
import { buffCatalog } from "../lib/buff-catalog.mjs";

const D = fileURLToPath(new URL("../data/", import.meta.url));
const have = existsSync(D + "game/hud.json") && existsSync(D + "sprites/ui/SkillIcon/CoolTime/15.png");
let bank = null, pics = [];
if (have) {
  const H = JSON.parse(readFileSync(D + "game/hud.json", "utf8"));
  for (const s of H.buffs.skills) if (s.icon?.sprite) pics.push({ id: s.id, name: s.name, im: decode(D + s.icon.sprite), ox: -s.icon.originX, oy: N - s.icon.originY });
  for (const s of H.buffs.items) if (existsSync(D + `sprites/hud/buff-items/${s.id}.png`)) pics.push({ id: s.id, name: s.name, im: decode(D + `sprites/hud/buff-items/${s.id}.png`), ox: -s.originX, oy: N - s.originY });
  const shades = [...Array(16).keys()].map((k) => decode(D + `sprites/ui/SkillIcon/CoolTime/${k}.png`));
  bank = buildBank({ plate: decode(D + "sprites/ui/BuffIcon/IconBase/0.png"), shades, pics });
  bank.shades = shades; bank.plate = decode(D + "sprites/ui/BuffIcon/IconBase/0.png");
}

test("every buff is recognised from its own look at every shade, up to buffs that share a picture", { skip: !have }, () => {
  const wrong = [];
  for (const p of pics) for (const k of [-1, 3, 8, 14]) {
    const r = identify(renderLook(bank.plate, p, bank.shades, k), bank), own = bank.looks.find((l) => l.id === p.id).group;
    if (r.group !== own || r.k !== k) wrong.push(`${p.name} k${k} -> ${r.name} k${r.k}`);
  }
  assert.deepEqual(wrong, []);
});

test("the shade level is read, a little noise does not change the answer, drawn digits are left out", { skip: !have }, () => {
  const digits = JSON.parse(readFileSync(D + "game/countdown-digits.json", "utf8")), P = prepare(digits);
  const p = pics.find((x) => x.name === "Haste"), px = renderLook(bank.plate, p, bank.shades, 6);
  for (let i = 0; i < px.length; i += 7) px[i] = Math.max(0, Math.min(255, px[i] + ((i % 3) - 1) * 6));     // noise
  const T = new Set(digits.seconds[30]); const ring = new Set();
  for (const k of T) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = k + dy * N + dx; if (!T.has(q)) ring.add(q); }
  for (const k of ring) px.set([0, 0, 0], k * 3);
  for (const k of T) px.set([231, 222, 51], k * 3);                                                          // the game's "30" on top
  const reading = readCountdown(cellsFromRgb(px), P); assert.deepEqual([reading.kind, reading.seconds], ["seconds", 30]);
  const r = identify(px, bank, digitCells(reading, P)); assert.equal(r.name, "Haste"); assert.equal(r.k, 6);
});

test("potions that differ in colour are told apart (Warrior purple, Magic blue, Sniper pink, Dexterity orange, Speed red)", { skip: !have }, () => {
  const names = ["Warrior Potion", "Magic Potion", "Sniper Potion", "Dexterity Potion", "Speed Potion"], groups = new Set();
  for (const n of names) { const p = pics.find((x) => x.name === n); const r = identify(renderLook(bank.plate, p, bank.shades, 2), bank); assert.equal(r.name, n); groups.add(r.group); }
  assert.equal(groups.size, names.length);
});

test("an icon stays the same buff over a run: a near tie does not switch it, a clearly better one does", { skip: !have }, () => {
  const a = pics.find((x) => x.name === "Warrior Potion"), b = pics.find((x) => x.name === "Speed Potion");
  const prev = identifyTracked(renderLook(bank.plate, a, bank.shades, 9), bank);
  assert.equal(prev.name, "Warrior Potion");
  // a look half way between the two potions: closer to Speed by a little, so the buff it already was is kept
  const mix = renderLook(bank.plate, a, bank.shades, 8), sp = renderLook(bank.plate, b, bank.shades, 8);
  for (let i = 0; i < mix.length; i++) mix[i] = mix[i] * 0.46 + sp[i] * 0.54;
  assert.equal(identifyTracked(mix, bank, null, prev, 30).name, "Warrior Potion");
  assert.equal(identifyTracked(renderLook(bank.plate, b, bank.shades, 7), bank, null, prev).name, "Speed Potion");
});

test("a patch is the buff it shows, not a look-alike, a neighbour or an empty slot", { skip: !have }, () => {
  const by = (n) => pics.find((x) => x.name === n), haste = by("Haste"), claw = by("Claw Booster"), warrior = by("Warrior Potion"), speed = by("Speed Potion");
  assert.equal(isThisBuff(renderLook(bank.plate, haste, bank.shades, 6), bank, haste.id), true);
  assert.equal(isThisBuff(renderLook(bank.plate, claw, bank.shades, 6), bank, haste.id), false);          // a neighbour slid into the slot
  assert.equal(isThisBuff(renderLook(bank.plate, speed, bank.shades, 3), bank, warrior.id), false);        // the other potion: same bottle, another colour
  assert.equal(isThisBuff(renderLook(bank.plate, warrior, bank.shades, 3), bank, warrior.id), true);
  const empty = new Float32Array(N * N * 3).fill(40);                                                       // a dark empty slot
  assert.equal(isThisBuff(empty, bank, haste.id), false);
});

test("every buff of the catalog (skills, items, the crafting kits) is recognised as itself at every shade (shade 15 shows nothing, so it equals none)", { skip: !have }, async () => {
  const cat = await buffCatalog(D), all = [];
  for (const e of [...cat.skills, ...cat.items]) all.push({ id: e.id, name: e.name, im: decode(D + e.icon.replace(/^\/data\//, "")), ox: e.placeX, oy: e.placeY });
  const b2 = buildBank({ plate: bank.plate, shades: bank.shades, pics: all }), wrong = [];
  for (const p of all) for (const k of [-1, 0, 4, 9, 14]) { const r = identify(renderLook(bank.plate, p, bank.shades, k), b2); if (r.group !== b2.groupOf.get(p.id) || r.k !== k) wrong.push(`${p.name} k${k} -> ${r.name} k${r.k}`); }
  assert.deepEqual(wrong, []); assert.ok(all.length >= 90, String(all.length));
});
