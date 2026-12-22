// Where the HP, MP and EXP parts of the overlay go. One design (a "layout"), used by every overlay (the web window and MWatch), so they always agree.
// Sizes are in "design pixels" of a 1080-high game window and grow with the window (height / 1080) and the layout's own scale.
//
//   const L = normalize(saved);            // any input in, a complete safe layout out
//   const A = arrange(L, { w, h });        // { scale, panel, parts: [{ id, x, y, w, h, cells? }] }, all in real pixels of that window

export const ANCHORS = ["top-left", "top-center", "top-right", "middle-left", "center", "middle-right", "bottom-left", "bottom-center", "bottom-right"];
export const STAT_ITEMS = [["perHour", "EXP / hour"], ["toLevel", "Time to level"], ["gained", "Gained"], ["left", "Left in level"], ["levelUps", "Level-ups"], ["session", "Session time"]];
export const TEXT_MODES = ["both", "value", "percent", "none"];
const PARTS = ["hp", "mp", "exp", "stats"], BARS = ["hp", "mp", "exp"];

export const DEFAULT_LAYOUT = {
  v: 1, rev: 0, show: true, style: "game", scale: 100, opacity: 100, crisp: true, mode: "together",
  together: { anchor: "top-center", dx: 0, dy: 1.5, orientation: "vertical", gap: 4, panel: true, order: ["hp", "mp", "exp", "stats"] },
  bars: {
    hp: { show: true, w: 300, h: 22, text: "both", anchor: "bottom-center", dx: -18, dy: -9 },
    mp: { show: true, w: 300, h: 22, text: "both", anchor: "bottom-center", dx: 18, dy: -9 },
    exp: { show: true, w: 300, h: 22, text: "both", anchor: "bottom-center", dx: 0, dy: -2 },
  },
  buffs: { show: true, size: 26, anchor: "auto", dx: 0, dy: 0 },   // the running buffs: "auto" = a row under the bars, else placed like a group
  stats: { show: true, orientation: "grid", cellW: 142, cellH: 18, items: { perHour: true, toLevel: true, gained: true, left: true, levelUps: false, session: false }, anchor: "middle-right", dx: -1, dy: 0 },
};

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(hi, Math.max(lo, Number(v))) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const bool = (v, d) => (typeof v === "boolean" ? v : d);

/** Any input in, a complete layout out: every field present, in range, of the right kind. */
export function normalize(input) {
  const i = input && typeof input === "object" ? input : {}, D = DEFAULT_LAYOUT, t = i.together || {}, st = i.stats || {};
  const order = Array.isArray(t.order) ? t.order.filter((p, n, a) => PARTS.includes(p) && a.indexOf(p) === n) : [];
  for (const p of D.together.order) if (!order.includes(p)) order.push(p);
  const out = {
    v: 1, show: bool(i.show, D.show), rev: clamp(i.rev, 0, 1e9, 0), style: pick(i.style, ["game", "maple", "plain"], D.style), scale: clamp(i.scale, 40, 300, D.scale), opacity: clamp(i.opacity, 20, 100, D.opacity), crisp: bool(i.crisp, D.crisp), mode: pick(i.mode, ["together", "separate"], D.mode),
    together: { anchor: pick(t.anchor, ANCHORS, D.together.anchor), dx: clamp(t.dx, -50, 50, D.together.dx), dy: clamp(t.dy, -50, 50, D.together.dy), orientation: pick(t.orientation, ["vertical", "horizontal"], D.together.orientation), gap: clamp(t.gap, 0, 40, D.together.gap), panel: bool(t.panel, D.together.panel), order },
    bars: {}, stats: { show: bool(st.show, D.stats.show), orientation: pick(st.orientation, ["grid", "row", "column"], D.stats.orientation), cellW: clamp(st.cellW, 90, 260, D.stats.cellW), cellH: clamp(st.cellH, 12, 40, D.stats.cellH), items: {}, anchor: pick(st.anchor, ANCHORS, D.stats.anchor), dx: clamp(st.dx, -50, 50, D.stats.dx), dy: clamp(st.dy, -50, 50, D.stats.dy) },
  };
  const bf = i.buffs || {}; out.buffs = { show: bool(bf.show, D.buffs.show), size: clamp(bf.size, 14, 64, D.buffs.size), anchor: pick(bf.anchor, ["auto", ...ANCHORS], D.buffs.anchor), dx: clamp(bf.dx, -50, 50, D.buffs.dx), dy: clamp(bf.dy, -50, 50, D.buffs.dy) };
  out.level = Math.round(clamp(i.level, 0, 300, 0));   // manual level for the badge (0 = hidden); a level the reader sends wins
  for (const b of BARS) { const x = (i.bars || {})[b] || {}, d = D.bars[b]; out.bars[b] = { show: bool(x.show, d.show), w: clamp(x.w, 60, 900, d.w), h: clamp(x.h, 8, 80, d.h), text: pick(x.text, TEXT_MODES, d.text), anchor: pick(x.anchor, ANCHORS, d.anchor), dx: clamp(x.dx, -50, 50, d.dx), dy: clamp(x.dy, -50, 50, d.dy) }; }
  for (const [k] of STAT_ITEMS) out.stats.items[k] = bool((st.items || {})[k], D.stats.items[k]);
  return out;
}

/** The shown parts of a layout, with their size in design pixels. */
function sizes(L) {
  const parts = [];
  if (L.show === false) return parts;   // the whole HP/MP/EXP readout is switched off
  for (const id of L.mode === "together" ? L.together.order : PARTS) {
    if (id === "stats") {
      if (!L.stats.show) continue; const n = STAT_ITEMS.filter(([k]) => L.stats.items[k]).length; if (!n) continue;
      const cols = L.stats.orientation === "row" ? n : L.stats.orientation === "column" ? 1 : Math.min(2, n), rows = Math.ceil(n / cols);
      parts.push({ id, w: cols * L.stats.cellW, h: rows * L.stats.cellH, cols, rows, n });
    } else if (L.bars[id].show) parts.push({ id, w: L.bars[id].w, h: L.bars[id].h });
  }
  return parts;
}

const fx = (a) => (a.endsWith("left") ? 0 : a.endsWith("right") ? 1 : 0.5), fy = (a) => (a.startsWith("top") ? 0 : a.startsWith("bottom") ? 1 : 0.5);
/** Place a box of (bw x bh) pixels in a window: by its anchor, then moved by dx, dy percent of the window; always kept inside the window. */
function place(win, bw, bh, anchor, dx, dy) {
  const x = fx(anchor) * (win.w - bw) + (dx / 100) * win.w, y = fy(anchor) * (win.h - bh) + (dy / 100) * win.h;
  return { x: Math.round(Math.min(Math.max(0, x), Math.max(0, win.w - bw))), y: Math.round(Math.min(Math.max(0, y), Math.max(0, win.h - bh))) };
}

/** Real pixel rectangles for every shown part of the layout in a window of win.w x win.h. */
export function arrange(L, win) {
  // crisp (default): the scale is a WHOLE number (1x, 2x, 3x ...), so every pixel of the game's art is drawn as an exact block and no two parts overlap through rounding;
  // smooth keeps the exact fraction (any size, blurrier edges)
  const exact = (win.h / 1080) * (L.scale / 100), k = L.crisp === false ? exact : Math.max(1, Math.round(exact)), px = (v) => Math.max(1, Math.round(v * k)), list = sizes(L);
  const parts = [], mk = (p, x, y) => {
    const r = { id: p.id, x, y, w: px(p.w), h: px(p.h) };
    if (p.id === "stats") { const cw = px(L.stats.cellW), ch = px(L.stats.cellH); r.w = cw * p.cols; r.h = ch * p.rows; r.cells = STAT_ITEMS.filter(([key]) => L.stats.items[key]).map(([key, label], n) => ({ id: key, label, x: x + (n % p.cols) * cw, y: y + Math.floor(n / p.cols) * ch, w: cw, h: ch })); }
    return r;
  };
  let panel = null;
  if (L.mode === "separate") {
    for (const p of list) { const o = p.id === "stats" ? L.stats : L.bars[p.id], w = px(p.w), h = p.id === "stats" ? px(L.stats.cellH) * p.rows : px(p.h), at = place(win, p.id === "stats" ? px(L.stats.cellW) * p.cols : w, h, o.anchor, o.dx, o.dy); parts.push(mk(p, at.x, at.y)); }
  } else if (list.length) {
    const T = L.together, gap = px(T.gap), pad = T.panel ? px(8) : 0, vert = T.orientation === "vertical", sz = list.map((p) => ({ p, w: p.id === "stats" ? px(L.stats.cellW) * p.cols : px(p.w), h: p.id === "stats" ? px(L.stats.cellH) * p.rows : px(p.h) }));
    const bw = vert ? Math.max(...sz.map((s) => s.w)) : sz.reduce((a, s) => a + s.w, 0) + gap * (sz.length - 1), bh = vert ? sz.reduce((a, s) => a + s.h, 0) + gap * (sz.length - 1) : Math.max(...sz.map((s) => s.h));
    const W = bw + pad * 2, H = bh + pad * 2, at = place(win, W, H, T.anchor, T.dx, T.dy); let cx = at.x + pad, cy = at.y + pad;
    for (const s of sz) { parts.push(mk(s.p, vert ? cx + Math.round((bw - s.w) / 2) : cx, vert ? cy : cy + Math.round((bh - s.h) / 2))); if (vert) cy += s.h + gap; else cx += s.w + gap; }
    if (T.panel) panel = { x: at.x, y: at.y, w: W, h: H };
  }
  return { scale: k, panel, parts, win: { ...win } };
}

/** Where the row of n running buffs goes (real pixels): under the bars, or placed like a group. Pictures are L.buffs.size design pixels, the time left under each. */
export function buffSlot(L, A, n) {
  const b = L.buffs, k = A.scale, size = Math.max(8, Math.round(b.size * k)), gap = Math.max(2, Math.round(4 * k)), w = Math.max(1, n) * (size + gap) - gap, h = size + Math.round(size * 0.5);
  if (b.anchor === "auto") { const bottom = Math.max(A.panel ? A.panel.y + A.panel.h : 0, ...A.parts.map((r) => r.y + r.h)), left = A.panel ? A.panel.x : A.parts.length ? Math.min(...A.parts.map((r) => r.x)) : 0, at = place(A.win, w, h, "top-left", 0, 0); return { x: Math.min(left, Math.max(0, A.win.w - w)), y: Math.min(bottom + Math.round(6 * k), Math.max(0, A.win.h - h)), w, h, size, gap, ok: at != null }; }
  const at = place(A.win, w, h, b.anchor, b.dx, b.dy); return { ...at, w, h, size, gap, ok: true };
}
