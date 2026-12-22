// The active-buffs row of a vitals panel: game buff slots with the icon and the game's own countdown digits (data/game/countdown-digits.json:
// pixel masks on the 32 x 32 buff icon; seconds 5..59 yellow in the middle, whole minutes 1..9 white bottom left, 4..1 never drawn).
// layoutBuffsRow and timeCells are pure (tested; MWatch Services/Aura/AuraBuffsRow.cs has the same maths).
import { drawPanel } from "./overlay-bar.mjs";
import { drawSprite, fillSnapped } from "./overlay-pixel.mjs";

/** Width that holds n slots of size s in one line. */
export const buffsWidth = (n, s, gap = Math.max(1, Math.round(s / 8)), pad = gap) => n * s + Math.max(0, n - 1) * gap + 2 * pad;

/** Slots of size s (px) in a panel of width w, wrapping; gap between slots and margin pad (both s/8 when not given) are inside the box. */
export function layoutBuffsRow(n, w, s, gap = Math.max(1, Math.round(s / 8)), pad = gap) {
  const per = Math.max(1, Math.floor((w - 2 * pad + gap) / (s + gap) + 1e-6)), count = Math.max(0, Math.floor(n)), rows = Math.max(1, Math.ceil(count / per));
  return { w, h: rows * s + (rows - 1) * gap + 2 * pad, pad, gap, per, slots: Array.from({ length: count }, (_, i) => ({ x: pad + (i % per) * (s + gap), y: pad + Math.floor(i / per) * (s + gap) })) };
}

/** Which digit pixels to draw for a buff with `left` seconds: { kind: "sec" | "min", cells, outline } (indexes y*32+x) or null. data = countdown-digits.json. */
export function timeCells(left, data) {
  if (!data || !Number.isFinite(left)) return null;
  let kind, cells;
  if (left >= 60) { kind = "min"; cells = data.minutes[String(Math.min(9, Math.floor(left / 60)))]; } else { kind = "sec"; cells = data.seconds[String(Math.ceil(left))]; }
  if (!cells) return null;
  const on = new Set(cells), ring = new Set();
  for (const c of cells) { const x = c % 32, y = (c - x) / 32; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && nx < 32 && ny >= 0 && ny < 32 && !on.has(ny * 32 + nx)) ring.add(ny * 32 + nx); } }
  return { kind, cells, outline: [...ring] };
}

let DIGITS = null; if (typeof fetch === "function") fetch("/data/game/countdown-digits.json").then((r) => r.json()).then((j) => { DIGITS = j; }).catch(() => {});
const SLOT = typeof Image === "function" ? Object.assign(new Image(), { src: "/data/sprites/ui/BuffIcon/IconBase/0.png" }) : null;

/** Draws buffs [{ img, left }] with the panel at (x, y); returns the layout. */
export function drawBuffsRow(ctx, x, y, w, buffs, s, { panel = true, light = false, plate = true, gap = undefined, pad = undefined } = {}) {
  const L = layoutBuffsRow(buffs.length, w, s, gap, pad), u = s / 32, pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  if (panel) drawPanel(ctx, { x, y, w, h: L.h }, Math.max(1, Math.round(s / 32)), light);
  buffs.forEach((b, i) => {
    const sl = L.slots[i], bx = x + sl.x, by = y + sl.y;
    if (plate && SLOT?.complete && SLOT.naturalWidth) drawSprite(ctx, SLOT, bx, by, s, s);
    if (b.img?.complete && b.img.naturalWidth) drawSprite(ctx, b.img, bx, by, s, s);
    const t = timeCells(b.left, DIGITS); if (!t) return;
    const px = (list, c) => { ctx.fillStyle = c; for (const n of list) { const cx = n % 32; fillSnapped(ctx, bx + cx * u, by + (n - cx) / 32 * u, u, u); } };
    px(t.outline, "#000000"); px(t.cells, t.kind === "sec" ? `rgb(${(DIGITS.secondsFill || [220, 211, 59]).join(",")})` : "#ffffff");
  });
  ctx.imageSmoothingEnabled = pv; return L;
}
