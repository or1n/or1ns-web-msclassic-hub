// Sprite extraction tests. Run: node --test sprites.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { GameFiles, resolveUol, walkCanvases, frames, hairColour, hairBase, faceColour, faceBase, skinColour, safeName, OWNED_DIRS, mergeManifest, linkedPictures } from './sprites-lib.mjs';
import { decodeCanvas, buildStrip } from './image.mjs';

test('colour rules from the id', () => {
  assert.equal(hairColour(30007), 7); assert.equal(hairBase(30007), 30000);
  assert.equal(faceColour(20300), 3); assert.equal(faceBase(20312), 20012);
  assert.equal(skinColour(2004), 4); assert.equal(skinColour(12004), 4);
});

test('UOL resolution and canvas walk include UOL frames', () => {
  const c = { _type: 'Canvas', origin: { x: 1, y: 2 } };
  const tree = { a: { 0: c, 1: { _type: 'UOL', path: '0' } }, b: { _type: 'UOL', path: 'missing/0' } };
  assert.equal(resolveUol(tree, ['a'], '0'), c);
  const seen = [];
  walkCanvases(tree, tree, (p, n, uol) => seen.push(p.join('/') + (uol ? '*' : '')));
  assert.deepEqual(seen, ['a/0', 'a/1*']);
  assert.equal(frames(tree, tree.a, ['a']).length, 2);
  assert.equal(safeName('con'), '_con');
});

test('strip aligns frames on a shared origin', () => {
  const px = (w, h) => Buffer.alloc(w * h * 4, 255);
  const s = buildStrip([{ rgba: px(2, 2), width: 2, height: 2, ox: 0, oy: 2 }, { rgba: px(4, 1), width: 4, height: 1, ox: 2, oy: 1 }]);
  assert.equal(s.cellWidth, 4); assert.equal(s.width, 8); assert.equal(s.height, 2);
  assert.equal(s.originX, 2); assert.equal(s.originY, 2);
});

const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const game = existsSync(DATA) ? {} : { skip: 'game files not installed' };

test('cursor frames resolve through _outlink with origin and delay', game, () => {
  const gf = new GameFiles(DATA);
  const basic = gf.parse('UI', 'Basic.img');
  const cur = basic.tree.Cursor;
  assert.ok(Object.keys(cur).length >= 8);
  const f = cur['1']['0'];
  assert.equal(f._outlink, 'UI/_Canvas/Basic.img/Cursor/1/0');
  assert.equal(f.delay, 500);
  const r = gf.resolve(basic, f);
  const d = decodeCanvas(r.buf, r.px);
  assert.ok(d.width > 8 && d.height > 8);
  assert.ok(d.rgba.some((v, i) => i % 4 === 3 && v > 0), 'cursor has visible pixels');
  // Cursor 5 frame 3 is a UOL to frame 1.
  const fr = frames(basic.tree, cur['5'], ['Cursor', '5']);
  assert.equal(fr.length, 4);
  assert.ok(fr[3].viaUol && fr[3].node === cur['5']['1']);
});

test('hair 30000 resolves default hair, names and colours from String', game, () => {
  const gf = new GameFiles(DATA);
  const h = gf.parse('Character/Hair', '00030000.img');
  assert.equal(h.tree.info.islot, 'Hr');
  const r = gf.resolve(h, h.tree.default.hair);
  assert.ok(r, 'hair canvas resolves');
  const d = decodeCanvas(r.buf, r.px);
  assert.ok(d.width > 10 && d.height > 10);
  const eqp = JSON.stringify(gf.parse('String', 'Eqp.img').tree);
  assert.ok(/"30000":[{]"name":"[^"]+"/.test(eqp), 'hair 30000 has a name');
  const skin = gf.parse('Character', '00002000.img');
  assert.ok(gf.resolve(skin, skin.tree.stand1['0'].body));
});

test('a full sprite run only clears its own folders, never hud, keycaps or the hand-made sources', () => {
  assert.deepEqual([...OWNED_DIRS].sort(), ['character', 'effect', 'items', 'map', 'mobs', 'npcs', 'skills', 'ui']);
});

test('a partial sprite run keeps the manifest entries of the phases it did not run', () => {
  const e = (file, category) => ({ file, category, bytes: 10 });
  const prev = { entries: [e('ui/a.png', 'ui/other'), e('effect/b.png', 'effect/basic'), e('mobs/1/icon.png', 'mob/icon')], character: { skins: [1] }, mobLinks: { 1: 2 }, npcLinks: { 3: 4 }, mapReport: { m: 1 }, method: { filesRead: ['old.wz'] } };
  const next = { entries: [e('ui/c.png', 'ui/other')], character: {}, mobLinks: {}, npcLinks: {}, mapReport: {}, method: { filesRead: ['new.wz'] }, totals: {}, byCategory: {} };
  const m = mergeManifest(prev, next, new Set(['ui']));
  assert.deepEqual(m.entries.map((x) => x.file).sort(), ['mobs/1/icon.png', 'ui/c.png']);
  assert.deepEqual(m.totals, { files: 2, bytes: 20 });
  assert.deepEqual(m.byCategory['mob/icon'], { files: 1, bytes: 10 });
  assert.deepEqual([m.character, m.mobLinks, m.npcLinks, m.mapReport], [{ skins: [1] }, { 1: 2 }, { 3: 4 }, { m: 1 }]);
  assert.deepEqual(m.method.filesRead, ['new.wz', 'old.wz']);
  assert.equal(mergeManifest(prev, next, null), next);
});

test('a linked monster or NPC takes the picture at the end of its link chain', () => {
  const has = (id) => id === 5;
  assert.deepEqual(linkedPictures({ 1: 5, 2: 1, 3: 9, 4: 6, 6: 4, 5: 7 }, has), [[1, 5], [2, 5]]);
});
