// Minimal read-only WZ reader (PKG1). Zero-IV (Classic/GMS-new) strings, versioned offsets.
import { readFileSync } from 'node:fs';

// Read a compressed int: one signed byte, or -128 followed by an int32.
export function readCompressedInt(buf, pos) {
  const b = buf.readInt8(pos);
  if (b === -128) return { value: buf.readInt32LE(pos + 1), next: pos + 5 };
  return { value: b, next: pos + 1 };
}

// Compressed long: one signed byte, or -128 followed by an int64.
export function readCompressedLong(buf, pos) {
  const b = buf.readInt8(pos);
  if (b === -128) return { value: Number(buf.readBigInt64LE(pos + 1)), next: pos + 9 };
  return { value: b, next: pos + 1 };
}

// Decrypt a WZ string. key is an optional byte array (AES key stream); empty = zero IV.
export function readWzString(buf, pos, key = null) {
  const s = buf.readInt8(pos);
  pos += 1;
  if (s === 0) return { value: '', next: pos };
  if (s > 0) {
    // Unicode: length in chars, mask 0xAAAA+i
    let len = s;
    if (s === 127) { len = buf.readInt32LE(pos); pos += 4; }
    let out = '';
    let mask = 0xaaaa;
    for (let i = 0; i < len; i++) {
      let c = buf.readUInt16LE(pos + i * 2) ^ mask;
      if (key) c ^= (key[i * 2] | (key[i * 2 + 1] << 8));
      out += String.fromCharCode(c & 0xffff);
      mask = (mask + 1) & 0xffff;
    }
    return { value: out, next: pos + len * 2 };
  }
  // ASCII: length negative, mask 0xAA+i
  let len = -s;
  if (s === -128) { len = buf.readInt32LE(pos); pos += 4; }
  let out = '';
  let mask = 0xaa;
  for (let i = 0; i < len; i++) {
    let c = buf[pos + i] ^ mask;
    if (key) c ^= key[i];
    out += String.fromCharCode(c & 0xff);
    mask = (mask + 1) & 0xff;
  }
  return { value: out, next: pos + len };
}

// Version hash and its one-byte check value.
export function versionHash(v) {
  let h = 0;
  for (const ch of String(v)) h = (Math.imul(h, 32) + ch.charCodeAt(0) + 1) >>> 0;
  return h;
}
export function versionCheck(h) {
  return (0xff ^ (h >>> 24) ^ ((h >>> 16) & 0xff) ^ ((h >>> 8) & 0xff) ^ (h & 0xff)) & 0xff;
}

function rotl(x, n) { n &= 31; return ((x << n) | (x >>> (32 - n))) >>> 0; }

export class WzFile {
  constructor(path) {
    this.path = path;
    this.buf = readFileSync(path);
    if (this.buf.toString('latin1', 0, 4) !== 'PKG1') throw new Error('not PKG1: ' + path);
    this.fstart = this.buf.readUInt32LE(12);
    this.encVersion = this.buf.readUInt16LE(this.fstart);
    this.dirStart = this.fstart + 2;
    this.hash = null;
    this.version = null;
  }

  decOffset(pos, enc) {
    let o = (((pos - this.fstart) ^ 0xffffffff) >>> 0);
    o = Math.imul(o, this.hash) >>> 0;
    o = (o - 0x581c3f6d) >>> 0;
    o = rotl(o, o & 0x1f);
    o = ((o ^ enc) >>> 0);
    return (o + this.fstart * 2) >>> 0;
  }

  // Try versions 0..1000 whose check byte matches; keep the one whose entries point to valid data.
  detectVersion() {
    for (let v = 0; v <= 1000; v++) {
      const h = versionHash(v);
      if (versionCheck(h) !== this.encVersion) continue;
      this.hash = h;
      try {
        const entries = this.readDir(this.dirStart);
        if (entries.length && entries.every(e => e.offset < this.buf.length)) {
          const img = entries.find(e => e.type === 4);
          if (!img || this.buf[img.offset] === 0x73) { this.version = v; return v; }
        }
      } catch { /* wrong version */ }
    }
    throw new Error('version not found: ' + this.path);
  }

  readDir(pos) {
    const buf = this.buf;
    let r = readCompressedInt(buf, pos); pos = r.next;
    const n = r.value;
    if (n < 0 || n > 100000) throw new Error('bad dir count');
    const out = [];
    for (let i = 0; i < n; i++) {
      let type = buf[pos++];
      let name;
      if (type === 1) { pos += 10; continue; }
      if (type === 2) {
        const off = buf.readInt32LE(pos); pos += 4;
        type = buf[this.fstart + off];
        name = readWzString(buf, this.fstart + off + 1).value;
      } else if (type === 3 || type === 4) {
        const s = readWzString(buf, pos); name = s.value; pos = s.next;
      } else throw new Error('bad entry type ' + type);
      r = readCompressedInt(buf, pos); pos = r.next; const size = r.value;
      r = readCompressedInt(buf, pos); pos = r.next;
      const offset = this.decOffset(pos, buf.readUInt32LE(pos)); pos += 4;
      out.push({ type, name, size, offset });
    }
    return out;
  }

  // List every .img in the file as { path, offset }.
  listImages(pos = this.dirStart, prefix = '') {
    const res = [];
    for (const e of this.readDir(pos)) {
      if (e.type === 3) res.push(...this.listImages(e.offset, prefix + e.name + '/'));
      else res.push({ path: prefix + e.name, offset: e.offset });
    }
    return res;
  }

  // Parse an .img into a plain object tree (canvas pixels skipped).
  parseImage(offset) {
    const p = new ImgParser(this.buf, offset);
    return p.readExtended(offset);
  }
}

// Parse an .img held in its own buffer (for example a decrypted .ms entry).
export function parseImgBuffer(buf, offset = 0) {
  return new ImgParser(buf, offset).readExtended(offset);
}

// Follow a "/"-separated path inside a parsed tree.
export function getPath(node, path) {
  let n = node;
  for (const part of path.split('/')) { if (n == null) return undefined; n = n[part]; }
  return n;
}

class ImgParser {
  constructor(buf, base) { this.buf = buf; this.base = base; }

  // String block: inline (0x00/0x73) or offset into the image (0x01/0x1B).
  strBlock(pos) {
    const t = this.buf[pos];
    if (t === 0x00 || t === 0x73) return readWzString(this.buf, pos + 1);
    if (t === 0x01 || t === 0x1b) {
      const off = this.buf.readInt32LE(pos + 1);
      return { value: readWzString(this.buf, this.base + off).value, next: pos + 5 };
    }
    throw new Error('bad string block ' + t + ' at ' + pos);
  }

  props(pos) {
    const buf = this.buf;
    let r = readCompressedInt(buf, pos); pos = r.next;
    const obj = {};
    for (let i = 0; i < r.value; i++) {
      const nm = this.strBlock(pos); pos = nm.next;
      const t = buf[pos++];
      let v;
      switch (t) {
        case 0: v = null; break;
        case 2: case 11: v = buf.readInt16LE(pos); pos += 2; break;
        case 3: case 19: { const c = readCompressedInt(buf, pos); v = c.value; pos = c.next; break; }
        case 20: { const c = readCompressedLong(buf, pos); v = c.value; pos = c.next; break; }
        case 4: if (buf[pos] === 0x80) { v = buf.readFloatLE(pos + 1); pos += 5; } else { v = 0; pos += 1; } break;
        case 5: v = buf.readDoubleLE(pos); pos += 8; break;
        case 8: { const s = this.strBlock(pos); v = s.value; pos = s.next; break; }
        case 9: { const size = buf.readUInt32LE(pos); pos += 4; v = this.readExtended(pos); pos += size; break; }
        default: throw new Error('bad prop type ' + t + ' at ' + pos);
      }
      obj[nm.value] = v;
    }
    this.end = pos;
    return obj;
  }

  // Canvas pixel header: width, height, format (cint), scale byte, 4 reserved, int32 length, 1 pad byte, data (length - 1).
  canvasHeader(pos) {
    const buf = this.buf;
    const w = readCompressedInt(buf, pos); const h = readCompressedInt(buf, w.next);
    const f = readCompressedInt(buf, h.next); pos = f.next;
    const scale = buf[pos]; pos += 5;
    const len = buf.readInt32LE(pos); pos += 4;
    return { width: w.value, height: h.value, format: f.value, scale, offset: pos + 1, length: len - 1 };
  }

  readExtended(pos) {
    const s = this.strBlock(pos); pos = s.next;
    switch (s.value) {
      case 'Property': return this.props(pos + 2);
      case 'Canvas': {
        pos += 1;
        let sub = {};
        if (this.buf[pos++] === 1) { sub = this.props(pos + 2); pos = this.end; }
        return { _type: 'Canvas', ...sub, _px: this.canvasHeader(pos) };
      }
      case 'Shape2D#Vector2D': {
        const x = readCompressedInt(this.buf, pos); const y = readCompressedInt(this.buf, x.next);
        return { _type: 'Vector', x: x.value, y: y.value };
      }
      case 'UOL': return { _type: 'UOL', path: this.strBlock(pos + 1).value };
      case 'Sound_DX8': return { _type: 'Sound' };
      case 'Shape2D#Convex2D': return { _type: 'Convex' };
      default: return { _type: s.value };
    }
  }
}
