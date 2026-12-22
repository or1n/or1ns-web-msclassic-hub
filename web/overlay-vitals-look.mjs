// Draws one vitals bar block (HP / MP / EXP) in a configurable MapleStory look: background layers (frame, outline, dark gradient), label / value / percent
// positions, sizes, stripes. The maths is vitals-look.mjs (pure, shared vectors with MWatch); pictures are the game's own (see overlay-bar.mjs).
import { normalizeLook, layoutBlock } from "../formulas/vitals-look.mjs";
import { drawPanelSlice, drawGauge, drawNums, drawValue, numsWidth, labelImage, gameReady, panelReady } from "./overlay-bar.mjs";

/** The background layers over rect r at scale k: dark gradient (the game's panel with its light rim, a flat dark gradient without Frame, or a black fade at the top), Frame, Outline. */
function drawBackdrop(ctx, r, look, k) {
  const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  if (look.gradient === "panel") {
    if (look.frame && panelReady()) drawPanelSlice(ctx, { x: r.x + k, y: r.y + k, w: r.w - 2 * k, h: r.h - 2 * k }, k);
    else { const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, "#44474a"); g.addColorStop(1, "#1e2022"); ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(r.x + k, r.y + k, r.w - 2 * k, r.h - 2 * k, 4 * k); ctx.fill(); }
  } else if (look.gradient === "top") { const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, "rgba(0,0,0,0.85)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(r.x, r.y, r.w, r.h); }
  if (look.frame && look.gradient !== "panel") { const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, "#e4e6e8"); g.addColorStop(1, "#8c9094"); ctx.lineWidth = k; ctx.strokeStyle = g; ctx.beginPath(); ctx.roundRect(r.x + k * 1.5, r.y + k * 1.5, r.w - 3 * k, r.h - 3 * k, 4 * k); ctx.stroke(); }
  if (look.outline) { ctx.lineWidth = k; ctx.strokeStyle = "#14161a"; ctx.beginPath(); ctx.roundRect(r.x + k / 2, r.y + k / 2, r.w - k, r.h - k, 5 * k); ctx.stroke(); }
  ctx.imageSmoothingEnabled = pv;
}

/**
 * Draws the bar in box b ({ x, y, w, h }); the block is centred vertically, its scale k is the whole number that fits b.h best.
 * texts = { value: "[1596/1596]" | "", percent: "78%" | "" }. Returns false (nothing drawn) until the game pictures are loaded: the caller falls back to the plain gauge.
 */
export function drawVitalsBar(ctx, b, stat, f, rawLook, texts = {}) {
  if (!gameReady(stat) || !labelImage(stat)) return false;
  const look = normalizeLook(rawLook), lb = labelImage(stat), value = texts.value || "", percent = texts.percent || "", w = (k) => ({ w: b.w, k, labelW: lb.naturalWidth * k, valueW: numsWidth(value, k), percentW: numsWidth(percent, k) });
  const h1 = layoutBlock(look, w(1)).h, k = Math.max(1, Math.round(b.h / h1)), L = layoutBlock(look, w(k)), ox = b.x, oy = b.y + (b.h - L.h) / 2, pv = ctx.imageSmoothingEnabled;
  if (L.panel) drawBackdrop(ctx, { x: ox, y: oy, w: L.w, h: L.h }, look, k);
  drawGauge(ctx, ox + L.gauge.x, oy + L.gauge.y, L.gauge.w, L.gauge.s, stat, f, look.stripes);   // first: label, value and percent may sit inside it
  ctx.imageSmoothingEnabled = false;
  if (L.label) ctx.drawImage(lb, ox + L.label.x, oy + L.label.y, lb.naturalWidth * k * L.label.s, lb.naturalHeight * k * L.label.s);
  if (L.value) drawValue(ctx, value, ox + L.value.x, oy + L.value.y, k * L.value.s);
  if (L.percent) drawNums(ctx, percent, ox + L.percent.x, oy + L.percent.y, k * L.percent.s, "#ffffff");
  ctx.imageSmoothingEnabled = pv;
  return true;
}
