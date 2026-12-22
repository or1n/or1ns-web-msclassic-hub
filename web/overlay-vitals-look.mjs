// Draws one vitals bar block (HP / MP / EXP) in a configurable MapleStory look: background layers (frame, outline, dark gradient), label / value / percent
// positions, sizes, stripes. The maths is vitals-look.mjs (pure, shared vectors with MWatch); pictures are the game's own (see overlay-bar.mjs).
import { normalizeLook, layoutBlock } from "../formulas/vitals-look.mjs";
import { drawSprite } from "./overlay-pixel.mjs";
import { drawGauge, drawBar, drawNums, drawValue, numsWidth, labelImage, gameReady, vertical, inkLabel, PANEL_STOPS, WHITE } from "./overlay-bar.mjs";

const EDGE = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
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
  const light = look.gradient === "white", on = (pos) => pos.startsWith("inside"), word = light && !on(look.labelPos) ? inkLabel(stat, WHITE.label) || lb : lb;
  if (L.label) drawSprite(ctx, word, ox + L.label.x, oy + L.label.y, lb.naturalWidth * k * L.label.s, lb.naturalHeight * k * L.label.s);
  // text on the gauge gets a one-pixel dark edge in the game's letters: the empty part of the game's gauge is light grey
  const put = (at, pos, paint) => {
    if (!at) return;
    const x = ox + at.x, y = oy + at.y, s = k * at.s;
    if (on(pos)) for (const [dx, dy] of EDGE) paint(x + dx * s, y + dy * s, s, "#14161a", "#14161a");
    paint(x, y, s, ...(light && !on(pos) ? [WHITE.head, WHITE.value] : []));
  };
  put(L.value, look.valuePos, (x, y, s, head, ink) => drawValue(ctx, value, x, y, s, head, ink));
  put(L.percent, look.percentPos, (x, y, s, head) => drawNums(ctx, percent, x, y, s, head === "#14161a" ? head : light && !on(look.percentPos) ? WHITE.percent : "#ffffff"));
  ctx.imageSmoothingEnabled = pv;
  return true;
}
