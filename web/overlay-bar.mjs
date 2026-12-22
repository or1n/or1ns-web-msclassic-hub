// The gauge of a v3 aura "bar" part in its three styles (the style changes drawing only, never the layout box):
//   game  the game's own HP / MP / EXP gauge pictures (hub extract data/sprites/hud/gauge), nearest-neighbour, whole-number scale
//   maple the shared Maple UI look (shared/design maple tokens: dark groove, tan line) with a flat fill
//   plain a simple gauge.  MWatch/Services/Aura/AuraRender.cs (Bar) follows the same steps.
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
/** The status bar's panel (9-slice, 8 px corners; its own grey gradient with the light rim) inset by 1 k, with ONE thin dark outline (1 k) in the margin, as the game's UI. Nothing leaves the box r. */
export function drawPanelSlice(ctx, r, k) {
  const sw = PANEL.naturalWidth, sh = PANEL.naturalHeight, c = 8 * k, xs = [[0, 8, r.x, c], [8, sw - 16, r.x + c, r.w - 2 * c], [sw - 8, 8, r.x + r.w - c, c]], ys = [[0, 8, r.y, c], [8, sh - 16, r.y + c, r.h - 2 * c], [sh - 8, 8, r.y + r.h - c, c]];
  for (const [sy, sH, dy, dH] of ys) for (const [sx, sW, dx, dW] of xs) if (dW > 0 && dH > 0) ctx.drawImage(PANEL, sx, sy, sW, sH, dx, dy, dW, dH);
}
export function drawPanel(ctx, r, k) {
  const q = { x: r.x + k, y: r.y + k, w: r.w - 2 * k, h: r.h - 2 * k }, sw = PANEL.naturalWidth, sh = PANEL.naturalHeight, c = 8 * k;
  const xs = [[0, 8, q.x, c], [8, sw - 16, q.x + c, q.w - 2 * c], [sw - 8, 8, q.x + q.w - c, c]], ys = [[0, 8, q.y, c], [8, sh - 16, q.y + c, q.h - 2 * c], [sh - 8, 8, q.y + q.h - c, c]];
  for (const [sy, sH, dy, dH] of ys) for (const [sx, sW, dx, dW] of xs) if (dW > 0 && dH > 0) ctx.drawImage(PANEL, sx, sy, sW, sH, dx, dy, dW, dH);
  ctx.save(); ctx.lineWidth = k; ctx.strokeStyle = "#14161a"; ctx.beginPath(); ctx.roundRect(r.x + k / 2, r.y + k / 2, r.w - k, r.h - k, 5 * k); ctx.stroke(); ctx.restore();
}
const TINT = new Map();
/** The bitmap font atlas painted in one colour (cached): the font is white ink, the game shows its small values in yellow-green. */
function tinted(color) {
  if (!TINT.has(color) && ready(FONT?.img)) { const c = document.createElement("canvas"); c.width = FONT.img.naturalWidth; c.height = FONT.img.naturalHeight; const x = c.getContext("2d"); x.drawImage(FONT.img, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); TINT.set(color, c); }
  return TINT.get(color) || FONT.img;
}
/** Text in the game's bitmap font, left aligned at x, glyph pixels scaled by the whole number k. Returns the width drawn. */
export function drawNums(ctx, text, x, y, k, color = "#b4dc3c") {
  const src = tinted(color); let x0 = x;
  for (const c of text) { const g = FONT.by.get(c); if (!g) continue; ctx.drawImage(src, g.atlasX, 0, g.w, g.h, x0, y + (g.oy || 0) * k, g.w * k, g.h * k); x0 += g.w * k; }
  return x0 - x;
}
/** Game bar metrics for a layout box of height h: k = whole-number sprite scale, pad = the panel margin kept INSIDE the box (2 sprite px), so the panel never leaves the box or the screen. The content is 34 k tall: pad, 13 k label row, 1 k gap, 16 k gauge, pad. Same maths as AuraRender.GameBar. */
export const gameBarMetrics = (h) => { const k = Math.max(1, Math.round(h / 34)); return { k, pad: 2 * k }; };
/** The gauge alone at (gx, y): gauge width gw, whole-number scale s: trough, fill cut at f, a stripe every 10 percent over the fill (optional), the 3-slice frame on top. Height 16 s. */
export function drawGauge(ctx, gx, y, gw, s, stat, f, stripes = true) {
  const fr = PICS[`frame-${stat}`], fl = PICS[`fill-${stat}`], fh = 16 * s, e = 4 * s, fw = fr.naturalWidth, inner = Math.max(0, gw - 2 * s), pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  if (ready(BACK)) ctx.drawImage(BACK, 0, 1, 1, 14, gx + s, y + s, inner, 14 * s); else { ctx.fillStyle = "rgba(14,16,26,0.6)"; ctx.fillRect(gx + s, y + s, inner, 14 * s); }
  const srcW = Math.round(fl.naturalWidth * f), dstW = Math.round(inner * f);
  if (srcW > 0 && dstW > 0) ctx.drawImage(fl, 0, 0, srcW, fl.naturalHeight, gx + s, y + s, dstW, 14 * s);
  if (stripes) for (let n = 1; n < 10; n++) { const sx = gx + s + Math.round(inner * n / 10); if (sx - gx - s > dstW) break; ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(sx, y + s, s, 14 * s); ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(sx + s, y + s, s, 14 * s); }
  ctx.drawImage(fr, 0, 0, 4, 16, gx, y, e, fh); ctx.drawImage(fr, 4, 0, fw - 8, 16, gx + e, y, Math.max(0, gw - 2 * e), fh); ctx.drawImage(fr, fw - 4, 0, 4, 16, gx + gw - e, y, e, fh);
  ctx.imageSmoothingEnabled = pv;
}
/** Width in px of text in the bitmap font at scale k. */
export function numsWidth(text, k) { let w = 0; for (const c of text) w += (FONT?.by.get(c)?.w || 0) * k; return w; }
/** A value text: the plain number before the first "[" white, the bracket part green (as the game's EXP line); returns the width drawn. */
export function drawValue(ctx, text, x, y, k) {
  const cut = text.indexOf("["), head = cut > 0 ? text.slice(0, cut) : ""; let w = head ? drawNums(ctx, head, x, y, k, "#ffffff") + 2 * k : 0;
  return w + drawNums(ctx, cut > 0 ? text.slice(cut) : text, x + w, y, k);
}
/** The HP / MP / EXP word picture, or null. */
export const labelImage = (stat) => (ready(LABEL[stat]) ? LABEL[stat] : null);
/** One gauge block as the game lays it out: the word with its small value on top (13 k), the gauge below. */
export function drawGaugeBlock(ctx, gx, top, gw, k, stat, f, text) {
  const lb = LABEL[stat], pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
  ctx.drawImage(lb, gx, top, lb.naturalWidth * k, lb.naturalHeight * k);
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
  ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.fillStyle = col; ctx.fillRect(b.x, b.y, b.w * f, b.h);
}
