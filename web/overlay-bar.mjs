// The gauge of a v3 aura "bar" part in its three styles (the style changes drawing only, never the layout box):
//   game  the game's own HP / MP / EXP gauge pictures (hub extract data/sprites/hud/gauge), nearest-neighbour, whole-number scale
//   maple the shared Maple UI look (shared/design maple tokens: dark groove, tan line) with a flat fill
//   plain a simple gauge.  MWatch/Services/Aura/AuraRender.cs (Bar) follows the same steps.
import { drawPixels, drawSprite, fillSnapped } from "./overlay-pixel.mjs";

const GAUGE = "/data/sprites/hud/gauge/", KINDS = ["hp", "mp", "exp"];
const FILL = { hp: "#e2483f", mp: "#3f7fe2", exp: "#e2c13f" };
const PICS = typeof Image === "function" ? Object.fromEntries(KINDS.flatMap((k) => ["frame", "fill"].map((n) => [`${n}-${k}`, Object.assign(new Image(), { src: `${GAUGE}${n}-${k}.png` })]))) : {};
const img = (u) => (typeof Image === "function" ? Object.assign(new Image(), { src: u }) : null);
const PANEL = img(GAUGE + "panel.png"), LABEL = Object.fromEntries(KINDS.map((k) => [k, img(GAUGE + `label-${k}.png`)]));
const BACK = img("/data/sprites/ui/StatusBar/gauge/canvas_gaugeBack.png");   // the trough behind the fill (1 x 16, grey gradient), stretched
let FONT = null;   // the game's own bitmap number font (statusbar-gauge: 0-9 [ ] / % . ,), loaded once from the hub's own extract
if (typeof fetch === "function") fetch("/data/game/vitals-fonts.json").then((r) => r.json()).then((j) => { const f = j.fonts["statusbar-gauge"]; f.img = img(f.atlas); f.by = new Map(f.glyphs.map((g) => [g.ch, g])); FONT = f; }).catch(() => {});
const ready = (i) => !!i && i.complete && i.naturalWidth > 0;
/** The game's own UI font (NotoSansKRMedium, cut from the client UI files into the hub extract); font name "game" on a text part means this. Call ensureGameFont() once, then use fontFamily(name). */
export const GAME_FONT = "MapleUI";
let fontLoading = null;
export function ensureGameFont() { if (!fontLoading && typeof FontFace === "function" && typeof document !== "undefined") { fontLoading = new FontFace(GAME_FONT, "url(/data/sprites/hud/font/NotoSansKRMedium.ttf)").load().then((f) => { document.fonts.add(f); return true; }).catch(() => false); } return fontLoading || Promise.resolve(false); }
export const fontFamily = (name) => (name === "game" ? GAME_FONT : name);
/** True when the panel picture is loaded (info and buffs panels need it). */
export const panelReady = () => ready(PANEL);
/** True when the game gauge pictures for this stat are loaded. */
export const gameReady = (stat) => ready(PANEL) && ready(LABEL[stat]) && ready(FONT?.img) && ready(PICS[`frame-${stat}`]) && ready(PICS[`fill-${stat}`]);

/** The frame is 16 px tall with 4 px edges (3 slices), the fill is 14 px tall cut at the percentage; scale = whole number that fits the box height. */
export const PANEL_STOPS = ["#53585c", "#383c3f", "#232628"];
/** The white-grey of the game's own bottom bar (colours sampled from UI/StatusBar/backgrnd.png) and the dark inks that stay readable on it. MWatch uses the same. */
export const WHITE = { stops: ["#d8e0e4", "#eaf1f5", "#eaf1f5", "#dee6ec"], rim: "#ffffff", outline: "#6b7275", rowLine: "#b5c2cb", label: "#2a3138", head: "#2a3138", value: "#1d4e89", percent: "#2a3138", shadow: "#ffffff" };
/** A top-to-bottom gradient over rect r (evenly spaced colours); the first colour on a canvas that has no gradients. */
export function vertical(ctx, r, stops) {
  const g = ctx.createLinearGradient?.(0, r.y, 0, r.y + r.h);
  if (!g) return stops[0];
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g;
}
/** The solid panel behind the buffs row: the status bar's dark gradient (fully opaque: the game's panel.png itself is see-through), light rim, one dark outline. */
export function drawPanel(ctx, r, k, light = false) {
  ctx.save();
  ctx.fillStyle = vertical(ctx, r, light ? WHITE.stops : PANEL_STOPS); ctx.beginPath(); ctx.roundRect(r.x + k, r.y + k, r.w - 2 * k, r.h - 2 * k, 4 * k); ctx.fill();
  ctx.lineWidth = k; ctx.strokeStyle = light ? WHITE.rim : "#c0c4c8"; ctx.beginPath(); ctx.roundRect(r.x + k * 1.5, r.y + k * 1.5, r.w - 3 * k, r.h - 3 * k, 4 * k); ctx.stroke();
  ctx.strokeStyle = light ? WHITE.outline : "#14161a"; ctx.beginPath(); ctx.roundRect(r.x + k / 2, r.y + k / 2, r.w - k, r.h - k, 5 * k); ctx.stroke(); ctx.restore();
}
const TINT = new Map(), INKED = new Map();
/** The HP / MP / EXP word picture repainted in one colour (cached): the game's letters are white, unreadable on the white background. */
export function inkLabel(stat, color) {
  const im = LABEL[stat], key = stat + color; if (!ready(im)) return null;
  if (!INKED.has(key)) { const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext("2d"); x.drawImage(im, 0, 0);
    // the letters are the light pixels; the dark edge around them is dropped, else the word turns into a solid blob
    const d = x.getImageData(0, 0, c.width, c.height), rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    for (let i = 0; i < d.data.length; i += 4) { const lum = 0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2]; if (lum < 140) d.data[i + 3] = 0; else d.data.set(rgb, i); }
    x.putImageData(d, 0, 0); INKED.set(key, c); }
  return INKED.get(key);
}
/** The bitmap font atlas painted in one colour (cached): the font is white ink, the game shows its small values in yellow-green. */
function tinted(color) {
  if (!TINT.has(color) && ready(FONT?.img)) { const c = document.createElement("canvas"); c.width = FONT.img.naturalWidth; c.height = FONT.img.naturalHeight; const x = c.getContext("2d"); x.drawImage(FONT.img, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); TINT.set(color, c); }
  return TINT.get(color) || FONT.img;
}
/** Text in the game's bitmap font, left aligned at x, glyph pixels scaled by the whole number k. Returns the width drawn. */
export function drawNums(ctx, text, x, y, k, color = "#b4dc3c") {
  const src = tinted(color); let x0 = x;
  for (const c of text) { const g = FONT.by.get(c); if (!g) continue; drawPixels(ctx, src, g.atlasX, 0, g.w, g.h, x0, y + (g.oy || 0) * k, g.w * k, g.h * k); x0 += g.w * k; }
  return x0 - x;
}
/** Game bar metrics for a layout box of height h: k = whole-number sprite scale, pad = the panel margin kept INSIDE the box (2 sprite px), so the panel never leaves the box or the screen. The content is 34 k tall: pad, 13 k label row, 1 k gap, 16 k gauge, pad. Same maths as AuraRender.GameBar. */
export const gameBarMetrics = (h) => { const k = Math.max(1, Math.round(h / 34)); return { k, pad: 2 * k }; };
/** The 10 % marks over the gauge (x, y = its top-left): none | soft | line | notch | tick (over the filled part) | blocks (the whole gauge). docs/OVERLAY-LOOK.md. */
export function drawStripes(ctx, gx, y, inner, s, filled, style) {
  const kind = style === true ? "soft" : style; if (!kind || kind === "none") return;
  const mark = (colour, x, dy, w, h) => { ctx.fillStyle = colour; fillSnapped(ctx, x, y + dy * s, w * s, h * s); };
  for (let n = 1; n < 10; n++) {
    const sx = gx + s + (inner * n) / 10;
    if (kind === "blocks") { mark("#0e101a", sx - s, 1, 2, 14); continue; }
    if (sx - gx - s > filled) break;
    if (kind === "line") mark("rgba(0,0,0,0.45)", sx, 1, 1, 14);
    else if (kind === "notch") { mark("rgba(0,0,0,0.6)", sx, 1, 1, 4); mark("rgba(0,0,0,0.6)", sx, 11, 1, 4); }
    else if (kind === "tick") mark("rgba(255,255,255,0.55)", sx, 11, 1, 4);
    else { mark("rgba(0,0,0,0.12)", sx, 1, 1, 14); mark("rgba(255,255,255,0.07)", sx + s, 1, 1, 14); }
  }
}
/** The gauge alone at (gx, y): gauge width gw, scale s: trough, fill cut at f, the 10 % marks (stripes style), the 3-slice frame on top. Height 16 s. */
export function drawGauge(ctx, gx, y, gw, s, stat, f, stripes = "soft") {
  const fr = PICS[`frame-${stat}`], fl = PICS[`fill-${stat}`], fh = 16 * s, e = 4 * s, fw = fr.naturalWidth, inner = Math.max(0, gw - 2 * s), pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#0e101a"; fillSnapped(ctx, gx + s, y + s, inner, 14 * s);   // solid base under the game's trough picture
  if (ready(BACK)) drawPixels(ctx, BACK, 0, 1, 1, 14, gx + s, y + s, inner, 14 * s);
  const srcW = Math.round(fl.naturalWidth * f), dstW = inner * f;
  if (srcW > 0 && dstW > 0) drawPixels(ctx, fl, 0, 0, srcW, fl.naturalHeight, gx + s, y + s, dstW, 14 * s);
  drawStripes(ctx, gx, y, inner, s, dstW, stripes);
  drawPixels(ctx, fr, 0, 0, 4, 16, gx, y, e, fh); drawPixels(ctx, fr, 4, 0, fw - 8, 16, gx + e, y, Math.max(0, gw - 2 * e), fh); drawPixels(ctx, fr, fw - 4, 0, 4, 16, gx + gw - e, y, e, fh);
  ctx.imageSmoothingEnabled = pv;
}
/** Width in px of text in the bitmap font at scale k. */
export function numsWidth(text, k) { let w = 0; for (const c of text) w += (FONT?.by.get(c)?.w || 0) * k; return w; }
/** A value text: the plain number before the first "[" white, the bracket part green (as the game's EXP line); returns the width drawn. */
export function drawValue(ctx, text, x, y, k, headColor = "#ffffff", color = undefined) {
  const cut = text.indexOf("["), head = cut > 0 ? text.slice(0, cut) : ""; let w = head ? drawNums(ctx, head, x, y, k, headColor) + 2 * k : 0;
  return w + drawNums(ctx, cut > 0 ? text.slice(cut) : text, x + w, y, k, color);
}
/** The HP / MP / EXP word picture, or null. */
export const labelImage = (stat) => (ready(LABEL[stat]) ? LABEL[stat] : null);
/** One gauge block as the game lays it out: the word with its small value on top (13 k), the gauge below. */
export function drawGaugeBlock(ctx, gx, top, gw, k, stat, f, text) {
  const lb = LABEL[stat], pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  drawSprite(ctx, lb, gx, top, lb.naturalWidth * k, lb.naturalHeight * k);
  if (text) drawValue(ctx, text, gx + (lb.naturalWidth + 2) * k, top + 5 * k, k);
  ctx.imageSmoothingEnabled = pv; drawGauge(ctx, gx, top + 14 * k, gw, k, stat, f);
}

/** Draws the gauge in box b (x, y, w, h px) at fraction f (0..1); style falls back to plain until the game pictures load or when the stat has none. */
export function drawBar(ctx, b, stat, style, f, unit = 1, label = "") {
  f = Math.max(0, Math.min(1, Number.isFinite(f) ? f : 1));
  const col = FILL[stat] || FILL.hp, line = Math.max(1, Math.round(unit));
  if (style === "maple") {
    ctx.fillStyle = "#1b1d1e"; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = col; ctx.fillRect(b.x + line, b.y + line, Math.max(0, (b.w - 2 * line) * f), Math.max(0, b.h - 2 * line));
    ctx.lineWidth = line; ctx.strokeStyle = "#d9b98a"; ctx.strokeRect(b.x + line / 2, b.y + line / 2, b.w - line, b.h - line); return;
  }
  ctx.fillStyle = "#141414"; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = col; ctx.fillRect(b.x, b.y, b.w * f, b.h);
}
