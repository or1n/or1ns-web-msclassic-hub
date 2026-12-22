// v4 element layout, the reference for the vectors (overlay-v4-layout-vectors.json) that the web renderer and MWatch must match. Pure, px out.
//   layoutElement(el, ctx) -> { w, h, parts: { icon?, key?, text?, bar?, buffs? } }  boxes [x, y, w, h] relative to the element's own top-left (hug)
//   layoutDocument(doc, ctx) -> { [elementId]: { box: [x, y, w, h], parts } }  absolute px; individual groups use element.place, merged groups one place
// ctx = { W, H, buffCount?: 3 }: the game window size in px. Text width is an ESTIMATE: chars * 0.55 em (renderers measure for real; the vectors pin this estimate).
// Rules: icon = size % of H, square. Key = square, side = icon * size / 100 (size "auto" or match = the text line height). Text px = size % of H, line = 1.2 em.
// Bar = w % of W, h % of H (default 20 / 2). Part place: `at` is one of 9 points on the icon; icon and key sit INSIDE (own point = same point), text and bar sit
// OUTSIDE (own opposite edge touches the point; middle stays centred); then ox/oy in % of icon. Element scale multiplies every size. gap = % of H.
const COL = [0, 0.5, 1], ANCHORS = ["top-left", "top-center", "top-right", "middle-left", "middle-center", "middle-right", "bottom-left", "bottom-center", "bottom-right"];
const idx = (a) => Math.max(0, ANCHORS.indexOf(a)), r2 = (n) => Math.round(n * 100) / 100, EM_W = 0.55, LINE = 1.2, ROW_CHARS = 14;
const ICON_DEFAULT = 4, BAR_W = 20, BAR_H = 2;

const sizes = (el, ctx) => {
  const p = el.parts ?? {}, k = el.scale ?? 1, icon = (p.icon?.size ?? ICON_DEFAULT) / 100 * ctx.H * k, tpx = (p.text?.size ?? 4) / 100 * ctx.H * k;
  const key = p.key ? (p.key.match || p.key.size === "auto" ? tpx * LINE : icon * (p.key.size ?? 45) / 100) : 0;
  const bar = [(p.bar?.w === "auto" || p.bar?.w === undefined ? BAR_W : p.bar.w) / 100 * ctx.W * k, (p.bar?.h === "auto" || p.bar?.h === undefined ? BAR_H : p.bar.h) / 100 * ctx.H * k];
  return { icon, tpx, key, bar, k };
};

function attachBox(part, spec, iconBox, w, h, inside) {
  const i = idx(spec.at), c = i % 3, r = Math.floor(i / 3), px = iconBox[0] + COL[c] * iconBox[2], py = iconBox[1] + COL[r] * iconBox[3];
  const fx = inside ? COL[c] : 1 - COL[c], fy = inside ? COL[r] : 1 - COL[r];
  return [px - fx * w + (spec.ox ?? 0) / 100 * iconBox[2], py - fy * h + (spec.oy ?? 0) / 100 * iconBox[3], w, h];
}
const union = (boxes) => { const b = boxes.filter(Boolean); if (!b.length) return [0, 0, 0, 0]; const x0 = Math.min(...b.map((q) => q[0])), y0 = Math.min(...b.map((q) => q[1])), x1 = Math.max(...b.map((q) => q[0] + q[2])), y1 = Math.max(...b.map((q) => q[1] + q[3])); return [x0, y0, x1 - x0, y1 - y0]; };

export function layoutElement(el, ctx) {
  const s = sizes(el, ctx), p = el.parts ?? {}, parts = {};
  if (el.kind === "panel") {
    // ONE panel: bars (hp, mp, exp), then the details / map lines (order: bars-first | details-first), the buffs row glued above or below. "alone" = its own block at the top of the screen (layoutDocument).
    const sh = el.show ?? { hp: false, mp: false, exp: false, details: el.content === "info", map: false, buffs: el.content === "buffs" }, nb = ["hp", "mp", "exp"].filter((k) => sh[k]).length;
    const lines = (sh.details ? (el.details?.length ?? el.info?.rows?.length ?? 0) : 0) + (sh.map ? 1 : 0), blocks = [];
    const barsBox = nb ? [0, 0, s.bar[0], nb * s.bar[1] + (nb - 1) * s.bar[1] * 0.25] : null, textBox = lines || (sh.details && !nb) ? [0, 0, ROW_CHARS * EM_W * s.tpx, Math.max(1, lines) * LINE * s.tpx] : null;
    for (const [k, bx] of el.order === "details-first" ? [["text", textBox], ["bar", barsBox]] : [["bar", barsBox], ["text", textBox]]) if (bx) blocks.push([k, bx]);
    let y = 0; for (const [k, bx] of blocks) { parts[k] = [0, y, bx[2], bx[3]]; y += bx[3] + s.bar[1] * 0.25; }
    const n = ctx.buffCount ?? 3, g = s.icon * 0.1, bw = n * s.icon + (n - 1) * g;
    if (sh.buffs && !blocks.length) parts.buffs = [0, 0, bw, s.icon];
    else if (sh.buffs && (el.buffsAttach ?? "above") !== "alone") { const top = Math.min(...blocks.map(([, q]) => parts[q === barsBox ? "bar" : "text"][1])), end = Math.max(...Object.values(parts).map((q) => q[1] + q[3])), gap = 0.01 * ctx.H; parts.buffs = [0, (el.buffsAttach ?? "above") === "above" ? top - gap - s.icon : end + gap, bw, s.icon]; }
  } else {
    const icon = [0, 0, s.icon, s.icon]; parts.icon = icon;
    if (p.key?.on !== false && p.key) parts.key = attachBox("key", p.key, icon, s.key, s.key, true);
    if (p.text?.on !== false && p.text) parts.text = attachBox("text", p.text, icon, String(p.text.str ?? "").length * EM_W * s.tpx, LINE * s.tpx, false);
    if (p.bar?.on !== false && p.bar) parts.bar = attachBox("bar", p.bar, icon, s.bar[0], s.bar[1], false);
    if (p.icon?.on === false) delete parts.icon;
  }
  const b = union(Object.values(parts)), out = {};
  for (const [k, v] of Object.entries(parts)) out[k] = [r2(v[0] - b[0]), r2(v[1] - b[1]), r2(v[2]), r2(v[3])];
  return { w: r2(b[2]), h: r2(b[3]), parts: out };
}

/** Top-left of a hug box of size bw x bh whose anchor point sits at the screen anchor point plus the offset (same-point rule). */
export function placeBox(bw, bh, place, ctx) {
  const i = idx(place.anchor), c = i % 3, r = Math.floor(i / 3);
  return [r2(COL[c] * ctx.W + (place.dx ?? 0) / 100 * ctx.W - COL[c] * bw), r2(COL[r] * ctx.H + (place.dy ?? 0) / 100 * ctx.H - COL[r] * bh)];
}

export function layoutDocument(doc, ctx) {
  const out = {}, groups = Object.fromEntries((doc.groups ?? []).map((g) => [g.id, g]));
  const lay = new Map(doc.elements.filter((e) => e.on !== false).map((e) => [e, layoutElement(e, ctx)]));
  const put = (e, l, x, y) => { alone(e, l); out[e.id] = { box: [r2(x), r2(y), l.w, l.h], parts: Object.fromEntries(Object.entries(l.parts).map(([k, v]) => [k, [r2(x + v[0]), r2(y + v[1]), v[2], v[3]]])) }; };
  const done = new Set();
  const alone = (e, l) => { if (e.kind === "panel" && e.show?.buffs && e.buffsAttach === "alone" && (e.show.hp || e.show.mp || e.show.exp || e.show.details || e.show.map)) { const n = ctx.buffCount ?? 3, w = n * sizes(e, ctx).icon * 1.0 + (n - 1) * sizes(e, ctx).icon * 0.1, h = sizes(e, ctx).icon, [x, y] = placeBox(w, h, { anchor: "top-center", dx: 0, dy: 1 }, ctx); out[`${e.id}-buffs`] = { box: [x, y, r2(w), r2(h)], parts: { buffs: [x, y, r2(w), r2(h)] } }; } void l; };
  for (const [e, l] of lay) {
    const g = groups[e.group];
    if (!g || g.mode !== "merged") { const [x, y] = placeBox(l.w, l.h, e.place, ctx); put(e, l, x, y); continue; }
    if (done.has(g.id)) continue; done.add(g.id);
    const mem = [...lay].filter(([m]) => m.group === g.id), gap = g.gap / 100 * ctx.H, n = mem.length, pos = [];
    const cols = g.flow === "grid" ? Math.ceil(n / Math.max(1, g.rows)) : g.flow === "column" ? 1 : n, rowsN = Math.ceil(n / cols);
    const cw = Array(cols).fill(0), rh = Array(rowsN).fill(0);
    mem.forEach(([, m], i) => { const c = g.flow === "grid" ? Math.floor(i / g.rows) : g.flow === "column" ? 0 : i, r = g.flow === "grid" ? i % g.rows : g.flow === "column" ? i : 0; cw[c] = Math.max(cw[c], m.w); rh[r] = Math.max(rh[r], m.h); pos.push([c, r]); });
    const xs = cw.map((_, i) => cw.slice(0, i).reduce((a, b) => a + b + gap, 0)), ys = rh.map((_, i) => rh.slice(0, i).reduce((a, b) => a + b + gap, 0));
    const gw = cw.reduce((a, b) => a + b, 0) + gap * (cols - 1), gh = rh.reduce((a, b) => a + b, 0) + gap * (rowsN - 1), [gx, gy] = placeBox(gw, gh, g.place, ctx);
    mem.forEach(([m, l], i) => put(m, l, gx + xs[pos[i][0]], gy + ys[pos[i][1]]));
  }
  return out;
}
