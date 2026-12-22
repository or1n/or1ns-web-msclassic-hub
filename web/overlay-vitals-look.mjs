// Draws one vitals bar block (HP / MP / EXP) in a configurable MapleStory look: background layers (frame, outline, dark gradient), label / value / percent
// positions, sizes, stripes. The maths is vitals-look.mjs (pure, shared vectors with MWatch); pictures are the game's own (see overlay-bar.mjs).
import { normalizeLook, layoutBlock } from "../formulas/vitals-look.mjs";
import { drawGauge, drawBar, drawNums, drawValue, numsWidth, labelImage, gameReady, vertical, inkLabel, PANEL_STOPS, WHITE } from "./overlay-bar.mjs";

/**
 * The background layers over rect r at scale k, all fully solid: "panel" = the game status bar's dark gradient, "top" = black fading to dark grey, "white" = the white-grey of the game's bottom bar,
 * "off" = none (the Transparent choice). Frame = the light grey rim, Outline = one thin dark line outside it.
 */
export function drawBackdrop(ctx, r, look, k) {
  const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  if (look.gradient !== "off") { ctx.fillStyle = vertical(ctx, r, look.gradient === "white" ? WHITE.stops : look.gradient === "top" ? ["#000000", "#2a2d30", "#46494d"] : PANEL_STOPS); ctx.beginPath(); ctx.roundRect(r.x + k, r.y + k, r.w - 2 * k, r.h - 2 * k, 4 * k); ctx.fill(); }
  if (look.frame) { ctx.lineWidth = k; ctx.strokeStyle = look.gradient === "white" ? WHITE.rim : vertical(ctx, r, ["#e4e6e8", "#8c9094"]); ctx.beginPath(); ctx.roundRect(r.x + k * 1.5, r.y + k * 1.5, r.w - 3 * k, r.h - 3 * k, 4 * k); ctx.stroke(); }
  if (look.outline) { ctx.lineWidth = k; ctx.strokeStyle = look.gradient === "white" ? WHITE.outline : "#14161a"; ctx.beginPath(); ctx.roundRect(r.x + k / 2, r.y + k / 2, r.w - k, r.h - k, 5 * k); ctx.stroke(); }
  ctx.imageSmoothingEnabled = pv;
}

/**
 * Draws the bar in box b ({ x, y, w, h }); the block is centred vertically, its scale k is the whole number that fits b.h best.
 * texts = { value: "[1596/1596]" | "", percent: "78%" | "" }. Returns false (nothing drawn) until the game pictures are loaded: the caller falls back to the plain gauge.
 */
export function drawVitalsBar(ctx, b, stat, f, rawLook, texts = {}, { backdrop = true, barStyle = "game" } = {}) {
  if (!gameReady(stat) || !labelImage(stat)) return false;
  const look = normalizeLook(rawLook), lb = labelImage(stat), value = texts.value || "", percent = texts.percent || "", w = (k) => ({ w: b.w, k, labelW: lb.naturalWidth * k, valueW: numsWidth(value, k), percentW: numsWidth(percent, k) });
  const h1 = layoutBlock(look, w(1)).h, k = Math.max(1, Math.round(b.h / h1)), L = layoutBlock(look, w(k)), ox = b.x, oy = b.y + (b.h - L.h) / 2, pv = ctx.imageSmoothingEnabled;
  if (L.panel && backdrop) drawBackdrop(ctx, { x: ox, y: oy, w: L.w, h: L.h }, look, k);
  const gx = ox + L.gauge.x, gy = oy + L.gauge.y;   // the gauge first: label, value and percent may sit inside it
  if (barStyle === "game") drawGauge(ctx, gx, gy, L.gauge.w, L.gauge.s, stat, f, look.stripes);
  else drawBar(ctx, { x: gx, y: gy, w: L.gauge.w, h: L.gauge.h }, stat, barStyle, f, k);
  ctx.imageSmoothingEnabled = false;
  const light = look.gradient === "white", word = light && look.labelPos !== "inside" ? inkLabel(stat, WHITE.label) || lb : lb;
  if (L.label) ctx.drawImage(word, ox + L.label.x, oy + L.label.y, lb.naturalWidth * k * L.label.s, lb.naturalHeight * k * L.label.s);
  // text inside the gauge sits on a solid dark plate: the empty part of the game's gauge is light grey
  for (const [at, pos, width] of [[L.value, look.valuePos, numsWidth(value, k)], [L.percent, look.percentPos, numsWidth(percent, k)]]) {
    if (at && pos === "inside") { ctx.fillStyle = "#14161a"; ctx.fillRect(ox + at.x - k, oy + at.y - k, width * at.s + 2 * k, (7 * at.s + 2) * k); }
  }
  const onBack = (pos) => light && pos !== "inside";   // text inside the gauge keeps its dark plate and light ink
  if (L.value) drawValue(ctx, value, ox + L.value.x, oy + L.value.y, k * L.value.s, ...(onBack(look.valuePos) ? [WHITE.head, WHITE.value] : []));
  if (L.percent) drawNums(ctx, percent, ox + L.percent.x, oy + L.percent.y, k * L.percent.s, onBack(look.percentPos) ? WHITE.percent : "#ffffff");
  ctx.imageSmoothingEnabled = pv;
  return true;
}
