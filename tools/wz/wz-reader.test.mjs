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
