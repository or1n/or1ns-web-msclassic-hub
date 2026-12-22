// Pure layout of one aura (overlay spec v3, section 2): no DOM, no canvas. layoutAura(aura, area) returns pixel boxes; overlay-render.mjs draws them.
//   aura.layout  = { anchor (one of 9), dx, dy (% of the area, offset of the anchor point from the same point of the area), w, h (% of the area or "auto"), scale }
//   aura.display = parts (array, or { parts }): icon { size (% of area height) } | key { across, down, dx, dy, w, h (% of the icon) }
//                  | text { on, str, anchorTo: "icon"|"aura", across, down, dx, dy (% of the icon, or of the aura frame), w, h (% of the icon), size (% of area height), align }
//                  | bar { across, down (% of the icon), w, h (% of the area) }
// The ICON CENTRE is the anchor point; every other part sits relative to it. Anchor maths come from shared/js/anchor-box.mjs (one place).
// The relative path works in node (tests) and in the browser (the root clamps the extra ../).
import { anchorName, boxFromOffset, anchorPoint, clamp } from "../../../../../shared/js/anchor-box.mjs";

export const MAX_PARTS = 6;
const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
const pct = (v, d, lo = -500, hi = 500) => clamp(num(v, d), lo, hi);
const rect = (cx, cy, w, h) => ({ x: cx - w / 2, y: cy - h / 2, w, h });

/** The parts list of an aura (max 6, objects only). */
export function partsOf(aura) {
  const d = aura?.display, list = Array.isArray(d) ? d : Array.isArray(d?.parts) ? d.parts : [];
  return list.filter((p) => p && typeof p === "object" && p.on !== false).slice(0, MAX_PARTS);
}
/** Fills {buff} {key} {hp} {mp} {exp} {map} {perhour} {eta}; unknown tokens stay as they are. */
export function fillText(str, values = {}) {
  return String(str ?? "").slice(0, 120).replace(/\{(buff|key|hp|mp|exp|map|perhour|eta)\}/g, (m, k) => (values[k] ?? m));
}
const guessWidth = (s, px) => s.length * px * 0.55;

/**
 * Layout of one aura. area is the game window size (w, h in px); opts holds values and measure(text, px).
 * Returns anchor, frame, icon, key, text, bar and bounds; every box is x, y, w, h in px (top-left), or null when the part is off.
 */
export function layoutAura(aura, area, opts = {}) {
  aura = adaptStored(aura);   // a stored v3 aura is accepted as it is
  const W = Math.max(1, num(area?.w, 1)), H = Math.max(1, num(area?.h, 1)), L = aura?.layout || {};
  const anchor = anchorName(L.anchor ?? "center"), scale = clamp(num(L.scale, 1), 0.2, 8);
  const fw = L.w === "auto" || L.w == null ? 0 : clamp(num(L.w, 0) / 100 * W, 0, W), fh = L.h === "auto" || L.h == null ? 0 : clamp(num(L.h, 0) / 100 * H, 0, H);
  const frame = boxFromOffset(anchor, pct(L.dx, 0, -200, 200), pct(L.dy, 0, -200, 200), fw, fh, { w: W, h: H });
  const p0 = anchorPoint(frame, anchor), ax = p0.x, ay = p0.y;
  const parts = partsOf(aura), by = (t) => parts.find((p) => p.type === t);
  const ic = by("icon"), ky = by("key"), tx = by("text"), br = by("bar");
  const iconPx = clamp(num(ic?.size, 4.5) / 100 * H * scale, 8, Math.min(W, H) * 0.6);   // the icon is square; with no icon part it is only the reference size
  const out = { anchor: { x: ax, y: ay }, frame: { ...frame }, icon: null, key: null, text: null, bar: null };
  if (ic) out.icon = rect(ax, ay, iconPx, iconPx);
  const rel = (p, k = 1) => ({ x: ax + (pct(p.across, 0) + pct(p.dx, 0)) / 100 * iconPx * k, y: ay + (pct(p.down, 0) + pct(p.dy, 0)) / 100 * iconPx * k });
  if (ky) {
    const c = rel(ky), w = clamp(num(ky.w, 60) / 100 * iconPx, 6, W), h = clamp(num(ky.h, 60) / 100 * iconPx, 6, H);
    out.key = rect(c.x, c.y, w, h);
  }
  if (tx && tx.on !== false && aura?.display?.text !== false) {
    const px = clamp(num(tx.size, 3) / 100 * H * scale, 6, H), str = fillText(tx.str ?? tx.text ?? "", opts.values);
    const w = tx.w != null ? clamp(num(tx.w, 100) / 100 * iconPx, 4, W) : clamp((opts.measure || guessWidth)(str, px), 0, W), h = px * 1.2;
    let c;
    if (tx.anchorTo === "aura") {   // X/Y in % of the aura frame (the icon size when the frame is auto)
      const fwW = fw || iconPx, fhH = fh || iconPx;
      c = { x: ax + pct(tx.across, 0) / 100 * fwW + pct(tx.dx, 0) / 100 * fwW, y: ay + pct(tx.down, 0) / 100 * fhH + pct(tx.dy, 0) / 100 * fhH };
    } else c = rel(tx);
    const al = tx.align === "left" ? 0 : tx.align === "right" ? 1 : 0.5;   // which point of the text box sits at c
    out.text = { x: c.x - w * al, y: c.y - h / 2, w, h, px, str, align: tx.align || "center" };
  }
  if (br) {
    const c = rel(br), w = clamp(num(br.w, 12) / 100 * W, 4, W), h = clamp(num(br.h, 1.6) / 100 * H, 2, H);
    out.bar = rect(c.x, c.y, w, h);
  }
  const boxes = [out.icon, out.key, out.text, out.bar].filter(Boolean);
  if (!boxes.length) out.bounds = { x: ax, y: ay, w: 0, h: 0 };
  else {
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y)), x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    out.bounds = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  return out;
}

/** Key to icon-centre offset (% of the icon) of a v2 linked layout: right|left|top|bottom|overlap. */
function keyOffset(A) {
  const r = clamp(num(A.keyRatio, 0.6), 0.2, 1.5), g = num(A.gap, 8) / 10, o = clamp(num(A.overlap, 0.4), 0, 1);
  switch (A.keyPlace) {
    case "right": return { across: (0.5 + r / 2) * 100 + g, down: 0, r };
    case "left": return { across: -((0.5 + r / 2) * 100 + g), down: 0, r };
    case "top": return { across: 0, down: -((0.5 + r / 2) * 100 + g), r };
    case "bottom": return { across: 0, down: (0.5 + r / 2) * 100 + g, r };
    default: { const c = (0.5 + r * (0.5 - o)) * 100; return { across: c, down: c, r }; }   // overlap: the key sits over the icon's bottom-right corner
  }
}
/**
 * v2 design ({ text, size, x, y, arr, effect ... } from /api/overlay "design") to a v3 buff aura. Old data keeps rendering.
 * v2 x,y are % of the window for the centre of the whole alert; the v3 anchor is the icon centre, so with a linked layout the text
 * and key are placed from there. arr.text === false gives no text part.
 */
export function aura2FromDesign(d = {}) {
  // UNIT: every v3 size (icon.size, text.size, effects.size) is a percent of the screen HEIGHT; v2 design.size is a percent of the WIDTH, so it is converted here with the 16:9 reference (1920 x 1080).
  const A = d.arr || {}, size = num(d.size, 3) * 16 / 9, x = num(d.x, 50), y = num(d.y, 22);
  const effects = { font: d.font || "Segoe UI", weight: num(d.weight, 700), italic: !!d.italic, size, color: d.color || "#ffd23f", opacity: num(d.opacity, 100),
    effect: d.effect || "outline", effectColor: d.effectColor || "#000000", effectW: num(d.effectW, 3), anim: d.anim || "none", speed: num(d.speed, 0.8) };
  const base = { _n: 1, id: "buff-alert", name: "Buff alert", on: true, kind: "buff", trigger: { source: "buff", buffId: "any", when: "ends" }, effects };
  const text = String(d.text ?? "");
  if (!A.on) return { ...base, layout: { anchor: "center", dx: x - 50, dy: y - 50, w: "auto", h: "auto", scale: 1 },
    display: { parts: A.text === false || !text ? [] : [{ type: "text", str: text.replace(/\{icon\}\s*/g, ""), size, across: 0, down: 0, align: "center" }] } };
  const iconSize = size * num(A.iconScale, 1.6), parts = [];
  if (A.icon !== false) parts.push({ type: "icon", size: iconSize });
  if (A.key !== false) { const k = keyOffset(A); parts.push({ type: "key", across: k.across, down: k.down, w: k.r * 100, h: k.r * 100 }); }
  if (A.text !== false && text) {
    const pl = A.place || "left", gap = 60 + num(A.gap, 8) / 10;   // the unit sits left of the text: the text starts right of the icon
    const p = { type: "text", str: text.replace(/\{(icon|key)\}\s*/g, ""), size, anchorTo: "icon", across: 0, down: 0, align: "center" };
    if (pl === "left") Object.assign(p, { across: gap, align: "left" });
    else if (pl === "right") Object.assign(p, { across: -gap, align: "right" });
    else if (pl === "top") p.down = gap + 40;
    else if (pl === "bottom") p.down = -(gap + 40);
    parts.push(p);
  }
  return { ...base, layout: { anchor: "center", dx: x - 50, dy: y - 50, w: "auto", h: "auto", scale: 1 }, display: { parts } };
}

// ---- stored v3 auras (formulas/overlay-v3.mjs) -> the layout/render shape above. The STORED shape wins; this is the only place that knows both. ----
const FONT_FAMILY = { system: "Segoe UI", sans: "Arial", serif: "Georgia", mono: "Consolas", maple: "Tahoma", pixel: "Courier New", impact: "Impact", rounded: "Trebuchet MS" };
/** A stored anchor ("middle-center") as the anchor-box name ("center"), and back. */
export const anchorFromStored = (a) => (a === "middle-center" ? "center" : a);
export const anchorToStored = (a) => (a === "center" ? "middle-center" : a);
const sizeNum = (v) => (v === "auto" || v == null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
/** Text size: ALWAYS a percent of the screen height (0.5 to 30). A value above 30 is an old pixel guess at 1080 high: divided by 10.8 once (the same rule as formulas/overlay-v3.mjs textSize). */
export const textSizePct = (size) => { const n = num(size, 4); return clamp(n > 30 ? n / 10.8 : n, 0.5, 30); };
/**
 * Stored v3 aura ({ layout:{anchor,dx,dy,w,h,scale}, display:[parts], effects:{ opacity 0..1, size, font name } }) to what layoutAura and renderAura read.
 * Idempotent: the result carries `_n` and is returned as it is. Parts: icon w = icon size (% of the screen height, auto = 4.5), key/text w,h = % of the icon,
 * bar w,h = % of the screen, text `text` -> `str`, bar `stat` -> `source`.
 * @param {any} aura @param {{ refH?: number }} [o]
 */
export function adaptStored(aura, { refH = 1080 } = {}) {
  if (!aura || aura._n) return aura;
  const L = aura.layout || {}, E = aura.effects || {}, list = Array.isArray(aura.display) ? aura.display : Array.isArray(aura.display?.parts) ? aura.display.parts : [];
  const parts = list.filter((p) => p && typeof p === "object").slice(0, MAX_PARTS).map((p) => {
    const o = { type: p.type, on: p.on !== false, anchorTo: p.anchorTo, across: p.across, down: p.down, dx: p.dx, dy: p.dy };
    const w = sizeNum(p.w), h = sizeNum(p.h);
    if (p.type === "icon") { if (p.size != null) o.size = p.size; else if (w != null) o.size = w; else if (E.size != null) o.size = Math.round(textSizePct(E.size) * 14) / 10; }   // auto: 1.4 x the text size, as the v2 linked layout
    else { if (w != null) o.w = w; if (h != null) o.h = h; }
    if (p.type === "text") { o.str = p.str ?? p.text ?? ""; o.align = p.align; o.size = p.size ?? (E.size != null ? textSizePct(E.size) : undefined); }
    if (p.type === "bar") o.source = p.source ?? p.stat ?? "hp";
    return o;
  });
  const op = Number(E.opacity);
  return { _n: 1, id: aura.id, name: aura.name, on: aura.on !== false, kind: aura.kind, trigger: aura.trigger, conditions: aura.conditions,
    layout: { anchor: anchorFromStored(L.anchor ?? "center"), dx: L.dx ?? 0, dy: L.dy ?? 0, w: sizeNum(L.w) ?? "auto", h: sizeNum(L.h) ?? "auto", scale: L.scale ?? 1 },
    display: { parts, ...(aura.display?.text === false ? { text: false } : {}) },
    effects: { ...E, font: FONT_FAMILY[E.font] || E.font || "Segoe UI", opacity: Number.isFinite(op) ? (op <= 1 ? op * 100 : op) : 100, ...(E.size != null ? { size: textSizePct(E.size) } : {}) } };
}
