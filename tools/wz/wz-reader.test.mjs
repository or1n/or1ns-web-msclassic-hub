// Unit test for string decryption and compressed ints. Run: node --test wz-reader.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCompressedInt, readWzString, versionHash, versionCheck } from './wz-reader.mjs';

test('compressed int: small and int32 forms', () => {
  assert.deepEqual(readCompressedInt(Buffer.from([0x05]), 0), { value: 5, next: 1 });
  assert.deepEqual(readCompressedInt(Buffer.from([0xfe]), 0), { value: -2, next: 1 });
  assert.deepEqual(readCompressedInt(Buffer.from([0x80, 0x10, 0x27, 0, 0]), 0), { value: 10000, next: 5 });
});

test('ascii string with 0xAA+i mask', () => {
  const text = 'Cash.img';
  const bytes = [256 - text.length, ...[...text].map((c, i) => c.charCodeAt(0) ^ (0xaa + i))];
  assert.equal(readWzString(Buffer.from(bytes), 0).value, text);
});

test('unicode string with 0xAAAA+i mask', () => {
  const text = 'Hé';
  const b = Buffer.alloc(1 + text.length * 2);
  b[0] = text.length;
  [...text].forEach((c, i) => b.writeUInt16LE(c.charCodeAt(0) ^ (0xaaaa + i), 1 + i * 2));
  assert.equal(readWzString(b, 0).value, text);
});

test('version 779 check byte is 0x22', () => {
  assert.equal(versionCheck(versionHash(779)), 0x22);
});

// ---- image decoding, rules, pack files and real game data ----
import { existsSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { decodePixels, encodePng, inflateCanvas, canvasToPng } from './image.mjs';
import { statRange, scrollTarget, parseElemAttr, clean } from './game-rules.mjs';
import { chachaBlock, MsFile } from './ms-file.mjs';
import { WzFile, parseImgBuffer } from './wz-reader.mjs';

test('BGRA4444 and BGRA8888 decode to RGBA', () => {
  // one pixel 0xF0 0x8F: lo=B?G? -> b=0, g=F; hi: r=F, a=8
  assert.deepEqual([...decodePixels(Buffer.from([0x0f, 0x8f]), 1, 1, 1)], [0xff, 0x00, 0xff, 0x88]);
  assert.deepEqual([...decodePixels(Buffer.from([1, 2, 3, 4]), 1, 1, 2)], [3, 2, 1, 4]);
});

test('RGB565 and 16x16 block RGB565', () => {
  assert.deepEqual([...decodePixels(Buffer.from([0x00, 0xf8]), 1, 1, 513)], [255, 0, 0, 255]);
  const px = decodePixels(Buffer.from([0x1f, 0x00]), 16, 16, 517);
  assert.equal(px.length, 16 * 16 * 4);
  assert.deepEqual([...px.subarray(px.length - 4)], [0, 0, 255, 255]);
});

test('canvas inflate (zlib and sync-flushed) and PNG round trip', () => {
  const raw = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(inflateCanvas(deflateSync(raw)), raw);
  const png = encodePng(Buffer.from([255, 0, 0, 255, 0, 255, 0, 128]), 2, 1);
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 2);
  const idat = png.indexOf('IDAT');
  const data = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  assert.deepEqual([...data], [0, 255, 0, 0, 255, 0, 255, 0, 128]);
});

test('ChaCha20 block matches RFC 7539 test vector 2.3.2', () => {
  const key = Buffer.from([...Array(32).keys()]);
  const nonce = Buffer.from('000000090000004a00000000', 'hex');
  assert.equal(chachaBlock(key, nonce, 1).subarray(0, 16).toString('hex'), '10f1e7e4d13b5915500fdd1fa32071c4');
});

test('stat range rule: +-(floor(base/10)+1), never below 0', () => {
  assert.deepEqual(statRange(0), { base: 0, min: 0, max: 1, average: 0.33, spread: 1 });
  const r = statRange(25);
  assert.equal(r.min, 22); assert.equal(r.max, 28); assert.equal(r.average, 25);
});

test('scroll target from id, elemAttr, clean', () => {
  assert.equal(scrollTarget(2043103).name, 'One-Handed Axe');
  assert.equal(scrollTarget(2040001).name, 'Hat');
  assert.equal(scrollTarget(2044503).name, 'Bow');
  assert.deepEqual(parseElemAttr('F3I2'), { fire: 'weak', ice: 'strong' });
  assert.deepEqual(clean({ a: 1, c: { _type: 'Canvas' }, v: { _type: 'Vector', x: 1, y: 2 }, e: {} }), { a: 1, v: { x: 1, y: 2 } });
});

// Tests below read the installed game files (read-only) and are skipped when they are absent.
const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const game = existsSync(DATA) ? {} : { skip: 'game files not installed' };
const openWz = rel => { const w = new WzFile(`${DATA}/${rel}`); w.detectVersion(); return w; };
const img = (w, name) => w.parseImage(w.listImages().find(i => i.path === name).offset);

test('known item names from String.wz', game, () => {
  const s = openWz('String/String_000.wz');
  const eqp = JSON.stringify(img(s, 'Eqp.img'));
  for (const n of ['Red Skullcap', 'Metal Koif', 'Fine Black Hanbok Hat', 'Blue Anakamoon']) assert.ok(eqp.includes(n), n);
  assert.equal(img(s, 'Consume.img')['2043103'].name, 'One-Handed Axe Attack Scroll: Chaos');
});

test('Red Skullcap icon decodes from the canvas file', game, () => {
  const t = img(openWz('Character/Cap/Cap_000.wz'), '01002002.img');
  assert.equal(t.info.reqLevel, 5);
  assert.equal(t.info.icon._outlink, 'Character/Cap/_Canvas/01002002.img/info/icon');
  const cw = openWz('Character/Cap/_Canvas/_Canvas_000.wz');
  const px = img(cw, '01002002.img').info.icon._px;
  const png = canvasToPng(cw.buf, px);
  assert.equal(png.readUInt32BE(16), px.width);
  assert.ok(px.width > 1 && px.width <= 64);
});

test('mob pack decrypts: Snail stats and Mushmom boss', game, () => {
  const ms = new MsFile(`${DATA}/Packs/Mob_00000.ms`);
  const read = id => parseImgBuffer(ms.read(ms.entries.find(e => e.name.endsWith(`/${id}.img`))), 0);
  assert.equal(read('0000002').info.level, 1);
  const mm = read('0700000').info;
  assert.equal(mm.boss, 1);
  assert.equal(mm.elemAttr, 'F3');
});

test('skill pack decrypts with level data', game, () => {
  const ms = new MsFile(`${DATA}/Packs/Skill_00000.ms`);
  const t = parseImgBuffer(ms.read(ms.entries.find(e => e.name === 'Skill/200.img')), 0);
  const lv = Object.values(t.skill)[0].level;
  assert.ok(Object.keys(lv).length >= 10);
});
