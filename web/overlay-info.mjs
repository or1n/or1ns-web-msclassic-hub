// The vitals info panel: rows of label (left) and value (right) on the game's dark panel, in the game's UI font (MapleUI = NotoSansKRMedium).
// layoutInfo is pure (tested; MWatch Services/Aura/AuraInfo.cs has the same maths); drawInfo paints it.
import { drawPanel, panelReady, GAME_FONT } from "./overlay-bar.mjs";

export const INFO_ROWS = [["perhour", "EXP / hour"], ["gained", "Gained"], ["levelups", "Level-ups"], ["eta", "Time to level"], ["remaining", "Left in level"], ["session", "Session time"], ["map", "Map"]];

/** Boxes for n rows at whole-number scale k in a panel of width w: panel margin 2 k, row height 12 k, font 9 k; label starts 3 k in, value ends 3 k before the right margin. */
export function layoutInfo(n, w, k) {
  const pad = 2 * k, rowH = 12 * k, count = Math.max(0, Math.floor(n));
  return { w, h: count * rowH + 2 * pad, pad, rowH, fontPx: 9 * k, labelX: pad + 3 * k, valueRight: w - pad - 3 * k,
    rows: Array.from({ length: count }, (_, i) => ({ y: pad + i * rowH, mid: pad + i * rowH + rowH / 2 })) };
}

/** Draws rows [{ label, value }] with the panel at (x, y); labels:false hides the label column. Returns the layout. */
export function drawInfo(ctx, x, y, w, rows, k, { labels = true } = {}) {
  const L = layoutInfo(rows.length, w, k);
  if (panelReady()) { const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; drawPanel(ctx, { x, y, w, h: L.h }, k); ctx.imageSmoothingEnabled = pv; }
  ctx.save(); ctx.font = `${L.fontPx}px "${GAME_FONT}", "Noto Sans KR", sans-serif`; ctx.textBaseline = "middle";
  rows.forEach((r, i) => {
    const my = y + L.rows[i].mid;
    const put = (t, tx, align, c) => { ctx.textAlign = align; ctx.fillStyle = "#000000b0"; ctx.fillText(t, tx + k, my + k); ctx.fillStyle = c; ctx.fillText(t, tx, my); };
    if (labels) put(String(r.label), x + L.labelX, "left", "#e6e6e6");
    put(String(r.value ?? "-"), x + L.valueRight, "right", "#ffd23c");
  });
  ctx.restore(); return L;
}
