// The v4 element renderer (docs/OVERLAY-UX.md): draws alerts and panels from the v4 document, canvas 2D like the v2/v3 renderer in overlay-render.mjs.
//   renderDocument(ctx, W, H, doc, values, opts)  lays the whole document out (merged groups, individual places) and draws every visible element
//   drawElement(ctx, el, entry, W, H, values, age, finishAt)  one element: whole-element glow / outline / opacity and the start / main / finish animation
// Boxes come from js/element-layout.mjs (the frozen reference), motion from js/element-anim.mjs (pure function of time). Parts: text, icon, key, bar,
// info (rows panel) and buffs row; a panel is drawn by overlay-panel.mjs, an alert's bar by overlay-bar.mjs. MWatch ElementRender.cs follows the same steps.
//   values: { buff, key, hp, mp, exp, map, perhour, eta (template tokens), hpPct, mpPct, expPct (0..1), hpText, mpText, expText ("842 / 1200"),
//             iconImg, buffs: [{ img, left }], info: { perhour: "1.2m", ... by info row id } }
import { layoutDocument, elementIconH, barRects } from "./js/element-layout.mjs";
import { animAt } from "./js/element-anim.mjs";
import { fillText } from "./js/aura-layout.mjs";
import { drawIcon, drawKeycap } from "./overlay-render.mjs";
import { drawBar, fontFamily } from "./overlay-bar.mjs";
import { drawVitalsPanel } from "./overlay-panel.mjs";
import { drawSprite } from "./overlay-pixel.mjs";

export const INFO_LABEL = { perhour: "EXP / hour", gained: "Gained", levelups: "Level-ups", ttl: "Time to level", left: "Left in level", session: "Session time", map: "Map" };
const FONT_CSS = { system: "Segoe UI", sans: "Arial", serif: "Georgia", mono: "Consolas", maple: "MapleStory", pixel: "Press Start 2P", impact: "Impact", rounded: "Trebuchet MS" };
const clamp01 = (n) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
/** CSS family list of a text part's font name; "maple-game" is the game's own UI font. */
export const familyOf = (name) => `"${name === "maple-game" ? fontFamily("game") : FONT_CSS[name] ?? "Segoe UI"}", "Segoe UI", sans-serif`;

function drawText(ctx, p, b, str, unit) {
  const px = b[3] / 1.2, cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2;
  ctx.save(); ctx.font = `${p.weight ?? 700} ${px}px ${familyOf(p.font)}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.miterLimit = 2;
  if (p.edge === "outline") { ctx.lineWidth = Math.max(1, px * 0.14); ctx.strokeStyle = p.edgeColor ?? "#000000"; ctx.strokeText(str, cx, cy); }
  else if (p.edge === "shadow") { ctx.fillStyle = p.edgeColor ?? "#000000"; const o = Math.max(1, Math.round(px * 0.07)); ctx.fillText(str, cx + o, cy + o); }
  ctx.fillStyle = p.color ?? "#ffffff"; ctx.fillText(str, cx, cy); ctx.restore(); void unit;
}
function drawKey(ctx, p, b, values) {
  const text = String(values.key ?? "?");
  if (p.style === "plain" || p.style === "bracket") drawText(ctx, { font: "maple-game", weight: 700, color: p.color, edge: "outline" }, [b[0], b[1], b[2], b[3]], p.style === "bracket" ? `[${text}]` : text);
  else drawKeycap(ctx, { text, px: b[3] }, b[0], b[1] + b[3] / 2);
}
function drawIconPart(ctx, p, b, values) {
  ctx.save(); ctx.globalAlpha *= clamp01(p.opacity ?? 1);
  if (p.border === "buff-frame") drawIcon(ctx, { px: b[3] }, b[0], b[1] + b[3] / 2, values.iconImg);
  else if (!values.iconImg?.complete || !values.iconImg.naturalWidth) drawIcon(ctx, { px: b[3] }, b[0], b[1] + b[3] / 2, null);   // no picture: a "?" slot at the real icon size
  else { drawSprite(ctx, values.iconImg, b[0], b[1], b[2], b[3]); if (p.border === "thin") { ctx.lineWidth = Math.max(1, b[3] / 32); ctx.strokeStyle = "#101010"; ctx.strokeRect(b[0], b[1], b[2], b[3]); } }
  ctx.restore();
}
function barLabel(bp, stat, values) { const f = clamp01(values[`${stat}Pct`]); return bp?.showValues ? String(values[`${stat}Text`] ?? "") : bp?.showPercent === false ? "" : `${Math.round(f * 100)}%`; }
function drawBars(ctx, box, stats, bp, values, unit) {
  barRects(box, stats.length).forEach((r, i) => drawBar(ctx, r, stats[i], bp?.style ?? "game", clamp01(values[`${stats[i]}Pct`]), unit, barLabel(bp, stats[i], values)));
}

/** All parts of one element at their boxes (px, absolute). */
function paintParts(ctx, el, L, H, values) {
  const P = L.parts, p = el.parts ?? {}, unit = H / 1080;
  if (el.kind === "panel") { drawVitalsPanel(ctx, el, L, H, values); return; }
  if (P.icon) drawIconPart(ctx, p.icon ?? {}, P.icon, values);
  if (P.bar) drawBars(ctx, P.bar, [p.bar?.stat ?? "hp"], p.bar, values, unit);
  if (P.key) drawKey(ctx, p.key ?? {}, P.key, values);
  if (P.text) drawText(ctx, p.text ?? {}, P.text, fillText(p.text?.str ?? "", values), unit);
}

const canvasOf = (w, h) => (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h) : typeof document !== "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : null);
/** Element-wide outline: the silhouette of everything drawn, stamped around itself in the outline colour, then the picture on top. */
function withOutline(ctx, box, o, unit, paint) {
  // the margin also holds text wider than the layout's estimate; the layer has the canvas's own pixel density
  const w = Math.max(1, o.width * unit), pad = Math.ceil(w) + 2 + Math.ceil(Math.max(box[2], box[3]) * 0.3), W = Math.ceil(box[2]) + 2 * pad, H = Math.ceil(box[3]) + 2 * pad, ox = box[0] - pad, oy = box[1] - pad;
  const d = Math.max(1, Math.min(4, ctx.getTransform?.()?.a || 1)), layer = canvasOf(Math.ceil(W * d), Math.ceil(H * d));
  if (!layer) return paint(ctx);
  const lc = layer.getContext("2d"); lc.scale(d, d); lc.translate(-ox, -oy); paint(lc); lc.setTransform(1, 0, 0, 1, 0, 0);
  const tint = canvasOf(layer.width, layer.height), tc = tint.getContext("2d"); tc.drawImage(layer, 0, 0); tc.globalCompositeOperation = "source-in"; tc.fillStyle = o.color; tc.fillRect(0, 0, layer.width, layer.height);
  const n = Math.max(8, Math.ceil(w * 4));
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ctx.drawImage(tint, ox + Math.cos(a) * w, oy + Math.sin(a) * w, layer.width / d, layer.height / d); }
  ctx.drawImage(layer, ox, oy, layer.width / d, layer.height / d);
}

/** Draws one element at its layout entry ({ box, parts } px); returns the animation state (done = it has left and must be dropped). */
export function drawElement(ctx, el, entry, W, H, values, age = 0, finishAt = null, { reducedMotion = false } = {}) {
  const still = el.kind === "panel";   // the vitals panel is always shown: stored effects and animations are ignored (MWatch does the same)
  const a = still ? { dx: 0, dy: 0, scale: 1, alpha: 1, done: false } : reducedMotion ? { dx: 0, dy: 0, scale: 1, alpha: finishAt != null && age >= finishAt ? 0 : 1, done: finishAt != null && age >= finishAt } : animAt(el.fx?.anim, age, finishAt, elementIconH(el, H));
  if (a.done) return a;
  const fx = still ? {} : el.fx ?? {}, b = entry.box, cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2, unit = H / 1080, paint = (c) => paintParts(c, el, entry, H, values);
  ctx.save(); ctx.globalAlpha = clamp01(fx.opacity ?? 1) * a.alpha; ctx.translate(cx + a.dx, cy + a.dy); ctx.scale(a.scale, a.scale); ctx.translate(-cx, -cy);
  const draw = (c) => (fx.outline?.on ? withOutline(c, b, fx.outline, unit, paint) : paint(c));
  // the blur follows the drawn size, with a floor so a small preview still shows it; shadow blur is not scaled by the canvas transform
  if (fx.glow?.on) { ctx.shadowColor = fx.glow.color; ctx.shadowBlur = (fx.glow.strength / 100) * Math.max(0.03 * H, 0.5 * elementIconH(el, H), 30) * (ctx.getTransform?.()?.a || 1); draw(ctx); draw(ctx); }   // several passes: one shadow pass is faint
  draw(ctx); ctx.restore();
  return a;
}

/**
 * Lays the whole document out and draws it. opts: { visible: Set of ids (default every element that is on), t: ms of the clock, t0: { id: ms the element appeared },
 * finishAt: { id: ms of the clock when it started to leave }, reducedMotion, buffCount, valuesFor(el, values) }. Returns { [id]: { box, parts, anim } } for hit testing.
 */
export function renderDocument(ctx, W, H, doc, values = {}, opts = {}) {
  const els = (doc.elements ?? []).filter((e) => e.on !== false && (!opts.visible || opts.visible.has(e.id)));
  const lay = layoutDocument({ ...doc, elements: els }, { W, H, buffCount: opts.buffCount ?? values.buffs?.length ?? 3 }), out = {};
  for (const el of els) {
    const entry = lay[el.id]; if (!entry) continue;
    const t0 = opts.t0?.[el.id] ?? 0, age = (opts.t ?? 0) - t0, fin = opts.finishAt?.[el.id], finishAt = fin == null ? null : fin - t0;
    out[el.id] = { ...entry, anim: drawElement(ctx, el, entry, W, H, opts.valuesFor?.(el, values) ?? values, age, finishAt, opts) };
  }
  return out;
}
