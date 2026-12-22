// The Vitals panel painter: one solid MapleStory panel with the HP / MP / EXP blocks (element.look), a details grid and a full-width map row.
// layoutPanel is pure (tested; MWatch must follow the same rules). The panel is drawn in units of the game's own pixels (u = screen height / 1080 * element scale).
import { normalizeLook, layoutBlock } from "../formulas/vitals-look.mjs";
import { drawBackdrop, drawVitalsBar } from "./overlay-vitals-look.mjs";
import { layoutGrid, drawGrid, DETAIL_LABEL } from "./overlay-info.mjs";
import { drawBuffsRow, buffsWidth } from "./overlay-buffs-row.mjs";
export { buffsWidth };
import { drawBar } from "./overlay-bar.mjs";

export const PAD = 4, SECTION_GAP = 3, MIN_SIDE_W = 96, MIN_W = 376;   // MIN_W: a panel with details or the map is never narrower (three columns fit)
const STATS = ["hp", "mp", "exp"];
/** Whole-number pixel scale at full size; fractional only below 1 (small preview or a 720p screen). */
export const panelScale = (H, scale = 1) => { const s = H / 1080 * scale; return s >= 1 ? Math.floor(s + 0.25) : s; };

/**
 * Everything in the panel, in game px relative to its top-left. w = panel width, avail = height of the element's layout box (bars stack while they fit, else
 * sit side by side), stats = shown bars, rows = detail ids, map = map row shown, order = bars-first | details-first.
 */
export function layoutPanel({ w, avail = Infinity, look, stats = [], rows = [], map = false, order = "bars-first" }) {
  const inner = Math.max(0, w - 2 * PAD), n = stats.length, bh = n ? layoutBlock(look, { w: inner, k: 1, labelW: 1, valueW: 1, percentW: 1 }).h : 0;
  const G = layoutGrid({ rows, map, w: inner, rowPad: look.rowPad, colPad: look.colPad }), stacked = n * bh + Math.max(0, n - 1) * look.gap;
  const side = n > 1 && stacked + (G.h ? G.h + SECTION_GAP : 0) + 2 * PAD > avail && (inner - (n - 1) * 2 * look.gap) / n >= MIN_SIDE_W;
  const barsH = n ? (side ? bh : stacked) : 0, bw = side ? (inner - (n - 1) * 2 * look.gap) / n : inner;
  const parts = [{ id: "bars", h: barsH }, { id: "grid", h: G.h }]; if (order === "details-first") parts.reverse();
  const at = {}; let y = PAD, any = false;
  for (const { id, h } of parts) { if (!h) continue; if (any) y += SECTION_GAP; at[id] = y; y += h; any = true; }
  const blocks = stats.map((stat, i) => ({ stat, x: PAD + (side ? i * (bw + 2 * look.gap) : 0), y: (at.bars ?? 0) + (side ? 0 : i * (bh + look.gap)), w: bw, h: bh }));
  return { w, h: y + PAD, blocks, grid: G.h ? { ...G, x: PAD, y: at.grid } : null };
}

const tight = (t) => String(t ?? "").replace(/\s+/g, "");
const union = (boxes) => { const x = Math.min(...boxes.map((b) => b[0])), y = Math.min(...boxes.map((b) => b[1])); return [x, y, Math.max(...boxes.map((b) => b[0] + b[2])) - x, Math.max(...boxes.map((b) => b[1] + b[3])) - y]; };

/** What the panel element shows, from the element alone. */
export function panelContent(el) {
  const sh = el.show ?? {};
  return { stats: STATS.filter((k) => sh[k]), rows: sh.details ? [...(el.details ?? [])] : [], map: !!sh.map, buffs: !!sh.buffs };
}

/** One HP / MP / EXP block in box q (game px), in the element's look and bar style. */
function drawBlock(ctx, q, look, style, values) {
  const f = Math.min(1, Math.max(0, Number(values[`${q.stat}Pct`] ?? 1) || 0)), raw = tight(values[`${q.stat}Text`]);
  // EXP's value is its percent: never draw both
  const texts = { value: raw && raw !== "-" && !(look.percentPos !== "hidden" && !raw.includes("/")) ? `[${raw}]` : "", percent: `${q.stat === "exp" ? (f * 100).toFixed(2) : Math.round(f * 100)}%` };
  if (!drawVitalsBar(ctx, q, q.stat, f, look, texts, { backdrop: false, barStyle: style })) drawBar(ctx, q, q.stat, style === "game" ? "plain" : style, f, 1);
}

/** Width of the drawing surface in the panel's own px. */
const screenWidth = (ctx) => (ctx.canvas?.width ?? Infinity) / (ctx.getTransform?.()?.a || 1);
/** The buffs row of a panel in screen px, or null: icon size, spacing and padding from element.look (game px times u). */
export function buffsRow(el, look, u, count) {
  if (!count) return null;
  const s = Math.max(8, 32 * look.buffSize * u), gap = look.buffGap * u, pad = look.buffPad * u;
  return { s, gap, pad, w: buffsWidth(count, s, gap, pad), h: s + 2 * pad };
}
const paintBuffs = (ctx, x, y, list, R, look) => drawBuffsRow(ctx, x, y, R.w, list, R.s, { gap: R.gap, pad: R.pad, panel: look.buffBack, plate: look.buffStyle === "plate", light: look.gradient === "white" });

/** Draws the panel element el at its layout entry L ({ box, parts } in px). */
export function drawVitalsPanel(ctx, el, L, H, values) {
  const P = L.parts, C = panelContent(el), look = normalizeLook(el.look), u = panelScale(H, el.scale ?? 1), boxes = [P.bar, P.text].filter(Boolean);
  const list = C.buffs ? (values.buffs ?? []) : [], R = buffsRow(el, look, u, list.length), between = 0.01 * H, above = (el.buffsAttach ?? "above") !== "below", alone = el.buffsAttach === "alone";
  let drawn = false;
  if (boxes.length && (C.stats.length || C.rows.length || C.map)) {
    const b = union(boxes), w = Math.max(b[2] / u, C.rows.length || C.map ? MIN_W : 0), A = layoutPanel({ w, avail: b[3] / u, look, stats: C.stats, rows: C.rows, map: C.map, order: el.order });
    const height = A.h * u, W = screenWidth(ctx), extra = R && !alone ? R.h + between : 0;
    // a panel in the lower half grows upward from its box, else downward; centred on the box and kept on the screen
    let top = Math.max(0, b[1] + b[3] / 2 > H / 2 ? b[1] + b[3] - height : b[1]);
    // the glued buffs row stays on the screen too: the panel makes room for it
    if (above) top = Math.max(top, extra); else if (top + height + extra > H) top = Math.max(0, H - height - extra);
    const left = Math.max(0, Math.min(W - w * u, b[0] + (b[2] - w * u) / 2));
    ctx.save(); ctx.translate(Math.round(left), Math.round(top)); ctx.scale(u, u);
    drawBackdrop(ctx, { x: 0, y: 0, w: A.w, h: A.h }, look, 1);
    for (const q of A.blocks) drawBlock(ctx, q, look, el.parts?.bar?.style ?? "game", values);
    if (A.grid) drawGrid(ctx, A.grid.x, A.grid.y, A.grid, (id) => ({ label: DETAIL_LABEL[id], value: values.info?.[id] }), { labels: el.info?.labels !== false, solid: look.gradient !== "off", light: look.gradient === "white" });
    ctx.restore();
    drawn = true;
    if (R && !alone) paintBuffs(ctx, Math.round(Math.max(0, Math.min(W - R.w, left + (w * u - R.w) / 2))), Math.round(above ? top - between - R.h : top + height + between), list, R, look);
  }
  if (!R || (drawn && !alone)) return;
  if (P.buffs) { const [x, y, boxW] = P.buffs; paintBuffs(ctx, Math.round(x + (boxW - R.w) / 2), Math.round(y), list, R, look); }
  else if (alone) paintBuffs(ctx, Math.round((screenWidth(ctx) - R.w) / 2), Math.round(H * 0.01), list, R, look);
}
