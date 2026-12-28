// The character composer and its store, with made-up one-colour sprites (no game art).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { chooseEquips, claimedSlots, isHidden, placeParts, orderParts, compose } from "./avatar.mjs";
import { indexManifest, characterParts, createAvatarStore, FRAME } from "./avatar-store.mjs";
import { encodePng } from "../tools/wz/image.mjs";
import { decodePng } from "./png-lite.mjs";
import { partFields } from "../tools/wz/sprites-lib.mjs";

const fill = (w, h, [r, g, b, a = 255]) => { const out = Buffer.alloc(w * h * 4); for (let i = 0; i < out.length; i += 4) out.set([r, g, b, a], i); return out; };
const part = (name, z, map, colour, extra = {}) => ({ name, z, map, ox: 0, oy: 0, width: 2, height: 2, rgba: fill(2, 2, colour), ...extra });
const at = (png, x, y) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)];
const zmap = ["weapon", "cap", "hairOverHead", "hair", "face", "head", "arm", "mailChest", "pants", "body"];
const smap = { weapon: "Wp", cap: "Cp", hairOverHead: "H1", hair: "H2", face: "Fc", head: "Hd", arm: "Bd", mailChest: "Ma", pants: "Pn", body: "Bd" };

test("one piece per kind, an overall replaces top and bottom, a cash weapon covers the weapon", () => {
  const got = chooseEquips([1040001, 1060001, 1050001, 1002001, 1002002, 1472000, 1702000]);
  assert.deepEqual(got.map((e) => e.id), [1002001, 1050001, 1472000]);
  assert.equal(got[2].cover, 1702000);
  assert.deepEqual(chooseEquips([1702000]), []);
});

test("parts hang on their joints", () => {
  const placed = placeParts([
    { name: "body", map: { navel: [-8, -21], neck: [-4, -32] }, ox: 16, oy: 31 },
    { name: "arm", map: { navel: [-13, -1], hand: [-1, 5] }, ox: 5, oy: 9 },
    { name: "weapon", map: { hand: [-19, 7] }, ox: 25, oy: 7 },
    { name: "lost", map: { tail: [0, 0] }, ox: 0, oy: 0 },
  ]);
  assert.deepEqual(placed.map((p) => [p.name, p.x, p.y]), [["body", -16, -31], ["arm", 0, -29], ["weapon", -2, -29]]);
});

test("the layer list is front first; unknown layers go on top", () => {
  assert.deepEqual(orderParts([{ z: "cap" }, { z: "body" }, { z: "??" }, { z: "face" }], zmap).map((p) => p.z), ["body", "face", "cap", "??"]);
});

test("a cap hides the hair it claims and nothing hides itself", () => {
  const claims = claimedSlots([{ rank: 0, vslot: "CpH1" }]);
  assert.equal(isHidden({ z: "hairOverHead" }, smap, claims), true);
  assert.equal(isHidden({ z: "hair" }, smap, claims), false);
  assert.equal(isHidden({ z: "cap", rank: 0 }, smap, claims), false);
  assert.equal(isHidden({ z: "unlisted" }, smap, claims), false);
  // a lower equip never hides a higher one
  assert.equal(isHidden({ z: "cap", rank: 0 }, smap, claimedSlots([{ rank: 5, vslot: "Cp" }])), false);
});

test("compose draws back to front and keeps a frame centred", () => {
  const body = part("body", "body", { neck: [0, 0] }, [255, 0, 0]);
  const head = part("head", "head", { neck: [0, 0] }, [0, 255, 0], { width: 1, height: 1, rgba: fill(1, 1, [0, 255, 0]) });
  const tight = compose([head, body], { zmap, smap });
  assert.equal(tight.width, 2);
  assert.deepEqual([...tight.rgba.subarray(0, 4)], [0, 255, 0, 255]);
  assert.deepEqual([...tight.rgba.subarray(4, 8)], [255, 0, 0, 255]);
  const framed = compose([body], { zmap, smap, frame: { left: -4, top: -4, right: 4, bottom: 4 } });
  assert.deepEqual([framed.width, framed.height], [8, 8]);
  assert.equal(compose([], { zmap, smap }), null);
});

test("joint points and layer are kept from the canvas", () => {
  assert.deepEqual(partFields({ map: { neck: { _type: "Vector", x: 1, y: -2 } } }, { z: "body" }), { map: { neck: [1, -2] }, z: "body" });
  assert.deepEqual(partFields({}, {}), {});
});

// ---------- the store over a made-up extract ----------
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "avatar-"));
  const entries = [];
  const add = async (file, colour, z, map, extra = {}) => {
    const path = join(dir, "sprites", file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, encodePng(fill(2, 2, colour), 2, 2));
    entries.push({ file, originX: 0, originY: 0, z, map, ...extra });
  };
  const body = "character/skin/2000/stand1/stand1/0/";
  await add(body + "body.png", [10, 0, 0], "body", { neck: [0, 0], navel: [1, 1] });
  await add("character/skin/2000/stand2/stand2/0/body.png", [20, 0, 0], "body", { neck: [0, 0], navel: [1, 1] });
  await add("character/skin/12000/front/front/head.png", [0, 10, 0], "head", { neck: [0, 2], brow: [0, 0] });
  await add("character/skin/12000/front/front/ear.png", [0, 99, 0], "head", { neck: [0, 2] });
  await add("character/hair/30000/default/default/hairOverHead.png", [0, 0, 10], "hairOverHead", { brow: [2, 0] });
  await add("character/face/20000/default/default/face.png", [0, 0, 20], "face", { brow: [-2, 0] });
  await add("items/equip/1002001/stand1/0/default.png", [50, 50, 50], "cap", { brow: [0, 2] }, { vslot: "CpH1" });
  await add("items/equip/1402000/stand2/0/weapon.png", [60, 60, 60], "weapon", { navel: [4, 0] }, { vslot: "Wp", stand: 2 });
  await add("items/equip/1702000/33/stand1/0/weapon.png", [70, 70, 70], "weapon", { navel: [4, 0] }, { vslot: "Wp" });
  await add("items/equip/1332000/stand1/0/weapon.png", [80, 80, 80], "weapon", { navel: [4, 0] }, { vslot: "Wp" });
  await mkdir(join(dir, "game"), { recursive: true });
  const manifest = { character: { zmap, smap }, entries };
  await writeFile(join(dir, "game", "sprites.json"), JSON.stringify(manifest));
  return { dir, manifest };
}

test("the store picks pose, hides hair under a cap and covers a weapon", async () => {
  const { dir, manifest } = await fixture();
  try {
    const index = indexManifest(manifest);
    const names = (q) => characterParts(index, { skin: 2000, hair: 30000, face: 20000, ...q }).parts.map((p) => p.file);
    assert.ok(names({ items: [] }).includes("character/skin/2000/stand1/stand1/0/body.png"));
    assert.ok(!names({ items: [] }).some((f) => f.endsWith("/ear.png")));
    assert.ok(names({ items: [1402000] }).includes("character/skin/2000/stand2/stand2/0/body.png"));
    assert.ok(names({ items: [1332000, 1702000] }).includes("items/equip/1702000/33/stand1/0/weapon.png"));
    assert.ok(names({ items: [1402000, 1702000] }).includes("items/equip/1402000/stand2/0/weapon.png"));
    assert.equal(characterParts(index, { skin: 2001, hair: 30000, face: 20000 }), null);

    const store = createAvatarStore(dir);
    assert.equal(await store.ready(), true);
    const colours = async (items) => { const png = decodePng(await store.look({ skin: 2000, hair: 30000, face: 20000, items })); const seen = new Set(); for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) seen.add(at(png, x, y).join()); return { png, seen }; };
    const bare = await colours([]);
    assert.deepEqual([bare.png.width, bare.png.height], [FRAME.right - FRAME.left, FRAME.bottom - FRAME.top]);
    assert.ok(bare.seen.has("0,0,10,255"), "hair shows");
    const capped = await colours([1002001, 9999999]);
    assert.ok(!capped.seen.has("0,0,10,255"), "the cap hides the hair; an unknown item is left out");
    assert.ok(capped.seen.has("50,50,50,255"));
    assert.ok(decodePng(await store.part(30000)).width < 20);
    assert.ok(await store.part(2000));
    assert.equal(await store.part(30007), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("no extract, or one without joint points: nothing is drawn", async () => {
  const dir = await mkdtemp(join(tmpdir(), "avatar-none-"));
  try {
    const store = createAvatarStore(dir);
    assert.equal(await store.ready(), false);
    assert.equal(await store.look({ skin: 2000, hair: 30000, face: 20000, items: [] }), null);
    assert.equal(indexManifest({ character: {}, entries: [] }), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
