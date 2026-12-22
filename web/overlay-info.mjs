// The details of the vitals panel as a grid: label left, value right in columns chosen from the number of rows and the panel width; the map has its own
// full-width row. layoutGrid is pure (tested; MWatch must follow the same rules), sizes in game px; drawGrid paints it in the game's UI font.
import { GAME_FONT, WHITE } from "./overlay-bar.mjs";

export const DETAIL_LABEL = { perhour: "EXP / hour", gained: "Gained", levelups: "Level-ups", ttl: "Time to level", left: "Left in level", session: "Session time", map: "Map" };
export const ROW_H = 16, FONT_PX = 11, COL_GAP = 10, MIN_CELL = 112;

/** Columns for n detail rows in width w: 1-3 rows share one line, 4 make two columns, 5 and more three; fewer when a cell would be narrower than MIN_CELL. */
export function columnsFor(n, w, gap = COL_GAP) {
  let cols = n <= 0 ? 0 : n <= 3 ? n : n === 4 ? 2 : 3;
  while (cols > 1 && (w - (cols - 1) * gap) / cols < MIN_CELL) cols--;
  return cols;
}
/** Cells { id, x, y, w, h } of the detail rows (row by row), then the map across the full width. rowPad = extra row height, colPad = gap between columns. */
export function layoutGrid({ rows = [], map = false, w, rowPad = 0, colPad = COL_GAP }) {
  const cols = columnsFor(rows.length, w, colPad), cw = cols ? (w - (cols - 1) * colPad) / cols : 0, rh = ROW_H + rowPad;
  const cells = rows.map((id, i) => ({ id, x: (i % cols) * (cw + colPad), y: Math.floor(i / cols) * rh, w: cw, h: rh }));
  const lines = cols ? Math.ceil(rows.length / cols) : 0;
  if (map) cells.push({ id: "map", x: 0, y: lines * rh, w, h: rh });
  return { w, h: (lines + (map ? 1 : 0)) * rh, cols, cells };
}

/** Draws grid G at (x, y). get(id) -> { label, value }; solid draws the thin row lines of the panel. */
export function drawGrid(ctx, x, y, G, get, { labels = true, solid = true, light = false } = {}) {
  ctx.save(); ctx.font = `${FONT_PX}px "${GAME_FONT}", "Noto Sans KR", sans-serif`; ctx.textBaseline = "middle";
  for (const c of G.cells) {
    const r = get(c.id), my = y + c.y + c.h / 2, x0 = x + c.x, value = String(r.value ?? "-");
    if (solid) { ctx.fillStyle = light ? WHITE.rowLine : "#2c2e30"; ctx.fillRect(x0, y + c.y + c.h - 1, c.w, 1); }
    const put = (t, tx, align, colour, max) => { ctx.textAlign = align; ctx.fillStyle = light ? WHITE.shadow : "#000000"; ctx.fillText(t, tx + 1, my + 1, max); ctx.fillStyle = colour; ctx.fillText(t, tx, my, max); };
    const vw = Math.min(c.w, ctx.measureText(value).width);
    if (labels) put(String(r.label), x0 + 2, "left", light ? WHITE.label : "#e6e6e6", Math.max(1, c.w - vw - 8));
    put(value, x0 + c.w - 2, "right", light ? WHITE.value : "#ffd23c", c.w - 4);
  }
  ctx.restore();
}
