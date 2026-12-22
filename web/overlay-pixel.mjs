// Game pictures at any size (0.01 steps): whole-number enlargements stay hard pixels; other sizes are enlarged by the next whole number first and then
// drawn down smoothly ("sharp bilinear"), so no game pixel comes out wider than its neighbour. Rectangles snap to device pixels.
const CACHE = new WeakMap(), MAX_UP = 8, MAX_KEPT = 200;
const whole = (r) => Math.abs(r - Math.round(r)) < 0.01;
const matrix = (ctx) => { const t = ctx.getTransform?.(); return t && !t.b && !t.c && t.a > 0 && t.d > 0 ? t : null; };

/** The rect moved onto whole device pixels (never thinner than one), in the context's own units. Rotated or unknown transforms: unchanged. */
export function snapRect(ctx, x, y, w, h) {
  const t = matrix(ctx); if (!t) return [x, y, w, h];
  const { a, d, e = 0, f = 0 } = t, x0 = Math.round(a * x + e), y0 = Math.round(d * y + f);
  const x1 = w > 0 ? Math.max(x0 + 1, Math.round(a * (x + w) + e)) : x0, y1 = h > 0 ? Math.max(y0 + 1, Math.round(d * (y + h) + f)) : y0;
  return [(x0 - e) / a, (y0 - f) / d, (x1 - x0) / a, (y1 - y0) / d];
}
export const fillSnapped = (ctx, x, y, w, h) => ctx.fillRect(...snapRect(ctx, x, y, w, h));

function enlarged(img, sx, sy, sw, sh, nx, ny) {
  if (typeof document === "undefined") return null;
  let m = CACHE.get(img); if (!m) CACHE.set(img, (m = new Map()));
  const key = `${sx},${sy},${sw},${sh},${nx},${ny}`; let c = m.get(key);
  if (!c) {
    c = document.createElement("canvas"); c.width = sw * nx; c.height = sh * ny;
    const x = c.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    if (m.size >= MAX_KEPT) m.clear(); m.set(key, c);
  }
  return c;
}

/** Draws the source rect of img into the destination rect. */
export function drawPixels(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh) {
  if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) return;
  const t = matrix(ctx), [x, y, w, h] = snapRect(ctx, dx, dy, dw, dh), rx = (w * (t?.a ?? 1)) / sw, ry = (h * (t?.d ?? 1)) / sh, pv = ctx.imageSmoothingEnabled;
  const big = !(whole(rx) && whole(ry)) && (rx > 1 || ry > 1) ? enlarged(img, sx, sy, sw, sh, Math.min(MAX_UP, Math.max(1, Math.ceil(rx))), Math.min(MAX_UP, Math.max(1, Math.ceil(ry)))) : null;
  ctx.imageSmoothingEnabled = !!big || (rx < 1 && ry < 1);
  if (big) ctx.drawImage(big, 0, 0, big.width, big.height, x, y, w, h); else ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.imageSmoothingEnabled = pv;
}
/** The whole picture into the destination rect. */
export const drawSprite = (ctx, img, x, y, w, h) => drawPixels(ctx, img, 0, 0, img.naturalWidth || img.width, img.naturalHeight || img.height, x, y, w, h);
