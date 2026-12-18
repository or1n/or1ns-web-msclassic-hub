// Minimal PNG reader (8-bit RGB / RGBA, not interlaced) for tests and tools. Node built-ins only.
import { inflateSync } from "node:zlib";

/** @param {Buffer} buf @returns {{ width: number, height: number, data: Uint8ClampedArray }} RGBA */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let p = 8, w = 0, h = 0, depth = 0, ct = 0, il = 0; const parts = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; ct = body[9]; il = body[12]; }
    else if (type === "IDAT") parts.push(body);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8 || (ct !== 2 && ct !== 6) || il) throw new Error("unsupported PNG (need 8-bit RGB/RGBA, not interlaced)");
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(parts)), out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[dst + i - bpp] : 0, b = y ? out[dst - stride + i] : 0, c = i >= bpp && y ? out[dst - stride + i - bpp] : 0;
      let v = raw[src + i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + i] = v & 255;
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = out[i * bpp]; data[i * 4 + 1] = out[i * bpp + 1]; data[i * 4 + 2] = out[i * bpp + 2]; data[i * 4 + 3] = bpp === 4 ? out[i * bpp + 3] : 255; }
  return { width: w, height: h, data };
}
