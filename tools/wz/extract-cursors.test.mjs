import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readCursors } from './extract-cursors.mjs';

test('readCursors: one png per frame with the game origin and delay, missing states reported', () => {
  const buf = deflateSync(Buffer.from([1, 2, 3, 255]));
  const canvas = { _type: 'Canvas', origin: { x: 3, y: 6 }, delay: 500, _px: { offset: 0, length: buf.length, width: 1, height: 1, format: 2, scale: 0 } };
  const gf = {
    parse: (dir, img) => ({ tree: img === 'Basic.img' ? { Cursor: { 1: { 0: canvas, 1: { _type: 'UOL', path: '0' } } } } : { '09000001': { iconRaw: { 0: canvas } } } }),
    resolve: (src, node) => ({ buf, px: node._px }),
  };
  const { manifest, files, problems } = readCursors(gf);
  assert.deepEqual(manifest['1'].frames, [
    { file: '1_0.png', w: 1, h: 1, ox: 3, oy: 6, ms: 500 },
    { file: '1_1.png', w: 1, h: 1, ox: 3, oy: 6, ms: 500 },
  ]);
  assert.equal(manifest.meso.frames.length, 1);
  assert.equal(files.size, 3);
  assert.equal(problems.length, 16);
});
