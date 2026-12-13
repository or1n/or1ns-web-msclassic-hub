// Canvas pixel decoding and a minimal PNG encoder (node:zlib only).
import { inflateSync, deflateSync, crc32, constants } from 'node:zlib';

// Game streams often end with a sync flush instead of a final block.
const inflate = d => inflateSync(d, { finishFlush: constants.Z_SYNC_FLUSH });

// Raw canvas bytes -> inflated pixel bytes. Data is zlib (78 xx) or, in older files,
// a list of [int32 length][block] chunks; with a zero IV the chunks are not XORed.
export function inflateCanvas(data) {
  if (data[0] === 0x78) return inflate(data);
  const parts = [];
  for (let p = 0; p + 4 <= data.length;) {
    const n = data.readInt32LE(p); p += 4;
    if (n <= 0 || p + n > data.length) break;
    parts.push(data.subarray(p, p + n)); p += n;
  }
  return inflate(Buffer.concat(parts));
}

const c4 = v => (v << 4) | v;
const c5 = v => (v << 3) | (v >> 2);
const c6 = v => (v << 2) | (v >> 4);

// Decode inflated pixels into RGBA8888. Supported formats:
// 1 BGRA4444, 2 BGRA8888, 257 ARGB1555,
// 513 RGB565, 517 RGB565 16x16 blocks, 1026 DXT3, 2050 DXT5.
export function decodePixels(px, width, height, format) {
  const out = Buffer.alloc(width * height * 4);
  const n = width * height;
  switch (format) {
    case 1:
      for (let i = 0; i < n; i++) {
        const lo = px[i * 2], hi = px[i * 2 + 1];
        out[i * 4] = c4(hi & 15); out[i * 4 + 1] = c4(lo >> 4); out[i * 4 + 2] = c4(lo & 15); out[i * 4 + 3] = c4(hi >> 4);
      }
      break;
    case 2:
      for (let i = 0; i < n; i++) {
        out[i * 4] = px[i * 4 + 2]; out[i * 4 + 1] = px[i * 4 + 1]; out[i * 4 + 2] = px[i * 4]; out[i * 4 + 3] = px[i * 4 + 3];
      }
      break;
    case 257:
      for (let i = 0; i < n; i++) {
        const v = px.readUInt16LE(i * 2);
        out[i * 4] = c5((v >> 10) & 31); out[i * 4 + 1] = c5((v >> 5) & 31); out[i * 4 + 2] = c5(v & 31); out[i * 4 + 3] = v & 0x8000 ? 255 : 0;
      }
      break;
    case 513:
      for (let i = 0; i < n; i++) put565(out, i, px.readUInt16LE(i * 2));
      break;
    case 517: {
      // One RGB565 value per 16x16 block.
      let p = 0;
      for (let by = 0; by < height; by += 16) for (let bx = 0; bx < width; bx += 16) {
        const v = px.readUInt16LE(p); p += 2;
        for (let y = by; y < Math.min(by + 16, height); y++) for (let x = bx; x < Math.min(bx + 16, width); x++) put565(out, y * width + x, v);
      }
      break;
    }
    case 1026: case 2050: decodeDxt(px, width, height, out, format === 1026 ? 3 : 5); break;
    default: throw new Error('unsupported pixel format ' + format);
  }
  return out;
}

function put565(out, i, v) {
  out[i * 4] = c5(v >> 11); out[i * 4 + 1] = c6((v >> 5) & 63); out[i * 4 + 2] = c5(v & 31); out[i * 4 + 3] = 255;
}

function decodeDxt(px, w, h, out, kind) {
  let p = 0;
  for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4) {
    const alpha = new Array(16);
    if (kind === 3) {
      for (let i = 0; i < 8; i++) { const b = px[p + i]; alpha[i * 2] = c4(b & 15); alpha[i * 2 + 1] = c4(b >> 4); }
    } else {
      const a0 = px[p], a1 = px[p + 1];
      const t = [a0, a1];
      if (a0 > a1) for (let i = 1; i < 7; i++) t.push(((7 - i) * a0 + i * a1) / 7 | 0);
      else { for (let i = 1; i < 5; i++) t.push(((5 - i) * a0 + i * a1) / 5 | 0); t.push(0, 255); }
      let bits = 0n;
      for (let i = 0; i < 6; i++) bits |= BigInt(px[p + 2 + i]) << BigInt(8 * i);
      for (let i = 0; i < 16; i++) alpha[i] = t[Number((bits >> BigInt(3 * i)) & 7n)];
    }
    p += 8;
    const v0 = px.readUInt16LE(p), v1 = px.readUInt16LE(p + 2);
    const rgb = v => [c5(v >> 11), c6((v >> 5) & 63), c5(v & 31)];
    const a = rgb(v0), b = rgb(v1);
    const col = [a, b, a.map((x, i) => (2 * x + b[i]) / 3 | 0), a.map((x, i) => (x + 2 * b[i]) / 3 | 0)];
    const idx = px.readUInt32LE(p + 4); p += 8;
    for (let i = 0; i < 16; i++) {
      const x = bx + (i & 3), y = by + (i >> 2);
      if (x >= w || y >= h) continue;
      const c = col[(idx >>> (2 * i)) & 3], o = (y * w + x) * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = alpha[i];
    }
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

// RGBA8888 -> PNG file bytes (colour type 6, filter 0 on every row).
export function encodePng(rgba, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Canvas node (with _px from the parser) in buffer -> PNG bytes.
export function canvasToPng(buf, px) {
  const { rgba, width, height } = decodeCanvas(buf, px);
  return encodePng(rgba, width, height);
}

// Canvas node pixels -> { rgba, width, height } (RGBA8888).
export function decodeCanvas(buf, px) {
  const data = inflateCanvas(buf.subarray(px.offset, px.offset + px.length));
  let { width, height } = px;
  // scale byte (format2): 4 means the stored image is 1/16 size (2^4); store as stored size.
  if (px.scale) { width = Math.ceil(width / (1 << px.scale)); height = Math.ceil(height / (1 << px.scale)); }
  return { rgba: decodePixels(data, width, height, px.format), width, height };
}

// Frames [{ rgba, width, height, ox, oy }] -> one horizontal strip with every frame
// placed on a shared origin, so the strip plays back as the in-game animation.
export function buildStrip(frames) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, -f.ox); minY = Math.min(minY, -f.oy);
    maxX = Math.max(maxX, f.width - f.ox); maxY = Math.max(maxY, f.height - f.oy);
  }
  const cw = maxX - minX, ch = maxY - minY, width = cw * frames.length, height = ch;
  const rgba = Buffer.alloc(width * height * 4);
  frames.forEach((f, i) => {
    const x0 = i * cw + (-f.ox - minX), y0 = -f.oy - minY;
    for (let y = 0; y < f.height; y++) f.rgba.copy(rgba, ((y0 + y) * width + x0) * 4, y * f.width * 4, (y + 1) * f.width * 4);
  });
  return { rgba, width, height, cellWidth: cw, originX: -minX, originY: -minY };
}
