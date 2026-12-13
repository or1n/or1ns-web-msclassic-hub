// Ported from WzComparerR2 (https://github.com/Kagamia/WzComparerR2, MIT licence); see that project for the original.
// Read-only reader for the .ms pack files (Data/Packs/*.ms, version 2) that hold Mob and Skill data.
// Layout: random prefix, salt, SNOW 2.0 encrypted header + entry table, 1024-aligned encrypted images.
// The cipher is SNOW 2.0 keystream with "plain = cipher - keystream" per 32-bit little-endian word.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { alpha_mul, alphainv_mul, T0, T1, T2, T3 } from './snow2-tables.mjs';

const amul = w => ((w << 8) ^ alpha_mul[w >>> 24]) >>> 0;
const ainv = w => ((w >>> 8) ^ alphainv_mul[w & 0xff]) >>> 0;
const tf = r => (T0[r & 0xff] ^ T1[(r >>> 8) & 0xff] ^ T2[(r >>> 16) & 0xff] ^ T3[r >>> 24]) >>> 0;

export class Snow2 {
  // key: 16 bytes. Bytes are sign-extended like the original (sbyte) implementation.
  constructor(key) {
    const k = i => (key[i] << 24 >> 24);
    const w = i => ((k(i) << 24) | (k(i + 1) << 16) | (k(i + 2) << 8) | k(i + 3)) >>> 0;
    const s = new Uint32Array(16);
    s[15] = w(0); s[14] = w(4); s[13] = w(8); s[12] = w(12);
    s[11] = ~s[15]; s[10] = ~s[14]; s[9] = ~s[13]; s[8] = ~s[12];
    s[7] = s[15]; s[6] = s[14]; s[5] = s[13]; s[4] = s[12];
    s[3] = ~s[15]; s[2] = ~s[14]; s[1] = ~s[13]; s[0] = ~s[12];
    let r1 = 0, r2 = 0;
    for (let round = 0; round < 2; round++) {
      for (let j = 0; j < 16; j++) {
        const out = ((r1 + s[(j + 15) & 15]) >>> 0) ^ r2;
        s[j] = amul(s[j]) ^ s[(j + 2) & 15] ^ ainv(s[(j + 11) & 15]) ^ out;
        const t = (r2 + s[(j + 5) & 15]) >>> 0;
        r2 = tf(r1); r1 = t;
      }
    }
    this.s = s; this.r1 = r1; this.r2 = r2;
    this.ks = new Uint32Array(16); this.idx = 16;
  }
  refresh() {
    const s = this.s; let { r1, r2 } = this;
    for (let j = 0; j < 16; j++) {
      s[j] = amul(s[j]) ^ s[(j + 2) & 15] ^ ainv(s[(j + 11) & 15]);
      const t = (r2 + s[(j + 5) & 15]) >>> 0;
      r2 = tf(r1); r1 = t;
      this.ks[j] = (((r1 + s[j]) >>> 0) ^ r2 ^ s[(j + 1) & 15]) >>> 0;
    }
    this.r1 = r1; this.r2 = r2; this.idx = 0;
  }
  // Decrypt whole 4-byte words of src into a new buffer (trailing partial word left as is).
  decrypt(src) {
    const out = Buffer.from(src);
    const n = out.length >>> 2;
    for (let i = 0; i < n; i++) {
      if (this.idx >= 16) this.refresh();
      out.writeUInt32LE((out.readUInt32LE(i * 4) - this.ks[this.idx++]) >>> 0, i * 4);
    }
    return out;
  }
}


// ChaCha20 (RFC 7539 block function, 20 rounds). Keeps a 64-byte block buffer like the
// game's reader so the "counter reset" quirk of the entry table can be reproduced.
const rotl32 = (v, n) => ((v << n) | (v >>> (32 - n))) >>> 0;
export function chachaBlock(key, nonce, counter) {
  const c = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574];
  const st = new Uint32Array(16);
  st.set(c);
  for (let i = 0; i < 8; i++) st[4 + i] = key.readUInt32LE(i * 4);
  st[12] = counter >>> 0;
  for (let i = 0; i < 3; i++) st[13 + i] = nonce.readUInt32LE(i * 4);
  const x = Uint32Array.from(st);
  const q = (a, b, cc, d) => {
    x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl32(x[d] ^ x[a], 16);
    x[cc] = (x[cc] + x[d]) >>> 0; x[b] = rotl32(x[b] ^ x[cc], 12);
    x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl32(x[d] ^ x[a], 8);
    x[cc] = (x[cc] + x[d]) >>> 0; x[b] = rotl32(x[b] ^ x[cc], 7);
  };
  for (let i = 0; i < 10; i++) {
    q(0, 4, 8, 12); q(1, 5, 9, 13); q(2, 6, 10, 14); q(3, 7, 11, 15);
    q(0, 5, 10, 15); q(1, 6, 11, 12); q(2, 7, 8, 13); q(3, 4, 9, 14);
  }
  const out = Buffer.alloc(64);
  for (let i = 0; i < 16; i++) out.writeUInt32LE((x[i] + st[i]) >>> 0, i * 4);
  return out;
}

// XOR data with the ChaCha20 stream starting at the given counter.
export function chachaXor(key, nonce, counter, data) {
  const out = Buffer.from(data);
  for (let p = 0, ctr = counter; p < out.length; p += 64, ctr++) {
    const ks = chachaBlock(key, nonce, ctr);
    for (let i = 0; i < 64 && p + i < out.length; i++) out[p + i] ^= ks[i];
  }
  return out;
}

class ChachaReader {
  constructor(buf, pos, key) {
    this.buf = buf; this.pos = pos; this.key = key; this.nonce = Buffer.alloc(12);
    this.ctr = 0; this.block = null; this.used = 64;
  }
  bytes(n) {
    const out = Buffer.alloc(n);
    let o = 0;
    while (o < n) {
      if (this.used >= 64) {
        const ks = chachaBlock(this.key, this.nonce, this.ctr++);
        this.block = Buffer.from(this.buf.subarray(this.pos, this.pos + 64)); this.pos += 64;
        for (let i = 0; i < 64; i++) this.block[i] ^= ks[i];
        this.used = 0;
      }
      const k = Math.min(n - o, 64 - this.used);
      this.block.copy(out, o, this.used, this.used + k);
      o += k; this.used += k;
    }
    if (this.used >= 64) this.ctr = 0; // the reference reader resets the counter here
    return out;
  }
  int() { return this.bytes(4).readInt32LE(0); }
}

const OBSCURE = Buffer.from([
  0x7b, 0x2f, 0x35, 0x48, 0x43, 0x95, 0x02, 0xb9, 0xae, 0x91, 0xa6, 0xe1, 0xd8, 0xd6, 0x24, 0xb4,
  0x33, 0x10, 0x1d, 0x3d, 0xc1, 0xbb, 0xc6, 0xf4, 0xa5, 0xfe, 0xb3, 0x69, 0x6b, 0x56, 0xe4, 0x75]);

const sum = (s, f) => [...s].reduce((a, c) => a + f(c.charCodeAt(0)), 0);
const fnv = s => { let h = 0x811c9dc5; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 0x1000193) >>> 0; return h; };

// Image key shared by both versions (length 16 for v2, 32 for v4).
function imageKey(salt, e, len) {
  const d = String(fnv(salt)).split('').map(Number);
  const nm = e.name, ek = e.key, key = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    key[i] = (i + nm.charCodeAt(i % nm.length) * (d[i % d.length] % 2 + ek[(d[(i + 2) % d.length] + i) % ek.length] + (d[(i + 1) % d.length] + i) % 5)) & 0xff;
  }
  return key;
}

export class MsFile {
  constructor(path) {
    this.path = path;
    this.buf = readFileSync(path);
    this.name = basename(path).toLowerCase();
    const buf = this.buf, name = this.name;
    const randLen = sum(name, c => c) % 312 + 30;
    const rand = Buffer.from(buf.subarray(0, randLen));
    // Version 4 (ChaCha20) stores a version byte XOR (rand[0] >> 1); version 2 (SNOW) does not.
    const r4 = Buffer.from(rand.map(b => ((b << 24 >> 24) >> 1) & 0xff));
    if ((buf[randLen] ^ r4[0]) === 4) this.openV4(randLen, r4);
    else this.openV2(randLen, rand);
  }

  openV4(pos, rand) {
    const buf = this.buf, name = this.name;
    const encVersion = buf[pos]; pos += 1;
    const hashedSaltLen = buf.readInt32LE(pos); pos += 4;
    const saltLen = (hashedSaltLen & 0xff) ^ rand[0];
    const saltBytes = buf.subarray(pos, pos + saltLen * 2); pos += saltLen * 2;
    let salt = '';
    for (let i = 0; i < saltLen; i++) { const a = rand[i] ^ saltBytes[i * 2]; salt += String.fromCharCode((((a | 0x4b) << 1) - a - 75) & 0xffff); }
    const fns = name + salt;
    const k1 = Buffer.alloc(32);
    for (let i = 0; i < 32; i++) k1[i] = ((fns.charCodeAt(i % fns.length) + i) & 0xff) ^ OBSCURE[i];
    const hdr = chachaXor(k1, Buffer.alloc(12), 0, buf.subarray(pos, pos + 8));
    const hash = hdr.readInt32LE(0), entryCount = hdr.readInt32LE(4);
    let h = hashedSaltLen + encVersion + 4 + entryCount;
    for (let i = 0; i < saltLen; i++) h += saltBytes.readUInt16LE(i * 2);
    if ((h | 0) !== hash) throw new Error('ms v4 header hash mismatch');
    this.version = 4; this.salt = salt; this.entryCount = entryCount;
    const entryStart = pos + 8 + sum(name, c => c * 3) % 212 + 64;
    const k2 = Buffer.alloc(32);
    for (let i = 0; i < 32; i++) k2[i] = ((i + (i % 3 + 2) * fns.charCodeAt(fns.length - 1 - (i % fns.length))) & 0xff) ^ OBSCURE[i];
    const r = new ChachaReader(buf, entryStart, k2);
    this.entries = [];
    for (let i = 0; i < entryCount; i++) {
      const nlen = r.int();
      const nm = r.bytes(nlen * 2).toString('utf16le');
      const e = { name: nm, checkSum: r.int(), flags: r.int(), startPos: r.int(), size: r.int(), sizeAligned: r.int() };
      r.int(); r.int();
      e.key = r.bytes(16); r.int(); r.int();
      this.entries.push(e);
    }
    this.setData(r.pos);
  }

  openV2(pos, rand) {
    const buf = this.buf, name = this.name;
    const hashedSaltLen = buf.readInt32LE(pos); pos += 4;
    const saltLen = (hashedSaltLen & 0xff) ^ rand[0];
    const saltBytes = buf.subarray(pos, pos + saltLen * 2); pos += saltLen * 2;
    let salt = '';
    for (let i = 0; i < saltLen; i++) salt += String.fromCharCode(rand[i] ^ saltBytes[i * 2]);
    const fns = name + salt;
    const key1 = Array.from({ length: 16 }, (_, i) => (fns.charCodeAt(i % fns.length) + i) & 0xff);
    const hdr = new Snow2(key1).decrypt(buf.subarray(pos, pos + 12));
    const hash = hdr.readInt32LE(0), version = hdr[4], entryCount = hdr.readInt32LE(5);
    if (version !== 2) throw new Error('unsupported ms version');
    let h = hashedSaltLen + version + entryCount;
    for (let i = 0; i < saltLen; i++) h += saltBytes.readUInt16LE(i * 2);
    if ((h | 0) !== hash) throw new Error('ms v2 header hash mismatch');
    this.version = 2; this.salt = salt; this.entryCount = entryCount;
    const start = pos + 9 + sum(name, c => c * 3) % 212 + 33;
    const key2 = Array.from({ length: 16 }, (_, i) => (i + (i % 3 + 2) * fns.charCodeAt(fns.length - 1 - (i % fns.length))) & 0xff);
    const win = new Snow2(key2).decrypt(buf.subarray(start, Math.min(buf.length, start + entryCount * 400 + 4096)));
    let p = 0;
    this.entries = [];
    for (let i = 0; i < entryCount; i++) {
      const nlen = win.readInt32LE(p); p += 4;
      const nm = win.toString('utf16le', p, p + nlen * 2); p += nlen * 2;
      const e = { name: nm, checkSum: win.readInt32LE(p), flags: win.readInt32LE(p + 4), startPos: win.readInt32LE(p + 8), size: win.readInt32LE(p + 12), sizeAligned: win.readInt32LE(p + 16) };
      p += 28; e.key = win.subarray(p, p + 16); p += 16;
      this.entries.push(e);
    }
    this.setData(start + p);
  }

  setData(pos) {
    if (pos & 0x3ff) pos = pos - (pos & 0x3ff) + 0x400;
    this.dataStart = pos;
    for (const e of this.entries) e.offset = pos + e.startPos * 1024;
  }

  // Decrypted bytes of one entry: an .img in the normal WZ image format at offset 0.
  read(e) {
    const raw = this.buf.subarray(e.offset, e.offset + Math.max(e.size, e.sizeAligned));
    if (this.version === 4) {
      const key = imageKey(this.salt, e, 32);
      for (let i = 0; i < 32; i++) key[i] ^= OBSCURE[i];
      const kh = fnv(this.salt), kh2 = kh >>> 1, kh3 = (kh2 ^ 0x6c) >>> 0;
      const d = Buffer.alloc(12);
      d.writeUInt32LE(kh, 0); d.writeUInt32LE(kh2, 4); d.writeUInt32LE(kh3, 8);
      for (let i = 0, a = 0, b = 0, c = 90, dd = 0; i < 12; i++) {
        d[i] ^= (dd + 11 * Math.floor(i / 11) + (c ^ (i >> 2)) + (a ^ b)) & 0xff;
        dd--; a += 8; b += 17; c += 43;
      }
      const nonce = Buffer.alloc(12); d.copy(nonce, 4, 0, 8);
      const counter = d.readUInt32LE(8);
      const head = Math.min(e.size, 1024);
      const out = Buffer.from(raw.subarray(0, e.size));
      chachaXor(key, nonce, counter, raw.subarray(0, head)).copy(out, 0);
      return out;
    }
    const key = imageKey(this.salt, e, 16);
    const once = new Snow2(key).decrypt(raw);
    const head = Math.min(e.size, 1024);
    // v2: the first 1024 bytes are encrypted twice; decrypt them again with a fresh stream.
    new Snow2(key).decrypt(once.subarray(0, (head + 3) & ~3)).copy(once, 0, 0, head);
    return once.subarray(0, e.size);
  }
}
