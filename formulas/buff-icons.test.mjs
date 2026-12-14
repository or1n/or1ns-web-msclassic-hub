import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decode } from "../tools/png.mjs";
import { buildBank, identify, renderLook, N } from "./buff-icons.mjs";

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

test("the shade level is read, a little noise does not change the answer, digits are ignored", { skip: !have }, () => {
  const p = pics.find((x) => x.name === "Haste"), px = renderLook(bank.plate, p, bank.shades, 6);
  for (let i = 0; i < px.length; i += 7) px[i] = Math.max(0, Math.min(255, px[i] + ((i % 3) - 1) * 6));     // noise
  for (let y = 10; y < 20; y++) for (let x = 8; x < 24; x++) { const o = (y * N + x) * 3; px[o] = 230; px[o + 1] = 220; px[o + 2] = 40; }   // yellow digits on top
  const r = identify(px, bank); assert.equal(r.name, "Haste"); assert.equal(r.k, 6);
});

test("buffs that draw the same picture share a group", { skip: !have }, () => {
  assert.ok(bank.groups.some((g) => g.names.length > 1), "the stat potions share one picture");
});
