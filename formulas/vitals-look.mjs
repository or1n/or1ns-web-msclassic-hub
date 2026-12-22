// The vitals panel look (element.look.*): option set, presets and the pure layout of one bar block. Pure, no I/O.
// Options and presets live in vitals-look.json (the editor is built from it); fields and placement rules: docs/OVERLAY-LOOK.md.
// MWatch Core/VitalsLook.cs has the same maths, checked against vitals-look-vectors.json on both sides.
import DATA from "./vitals-look.json" with { type: "json" };

export const LOOK = DATA;
export const LOOK_KEYS = Object.keys(DATA.defaults);
export const r2 = (n) => Math.round(n * 100) / 100;
const bool = (v, d) => (typeof v === "boolean" ? v : d), pick = (v, list, d) => (list.includes(v) ? v : d);
const size = (v, [lo, hi], d) => { const n = v === null || v === "" || typeof v === "boolean" ? NaN : Number(v); return Number.isFinite(n) ? r2(Math.min(hi, Math.max(lo, n))) : d; };
// values stored before the six places and the stripe styles
const OLD_POS = { labelPos: { inside: "inside-left", left: "beside" }, valuePos: { inside: "inside-right", right: "beside" }, percentPos: { inside: "inside-right", top: "above" } };

/** Old stored values (inside / left / right / top, stripes true / false) to the current ones; anything else is returned as it is. */
export function upgradeLookValue(key, v) {
  if (key === "stripes" && typeof v === "boolean") return v ? "soft" : "none";
  return OLD_POS[key]?.[v] ?? v;
}

/** Any stored look (or nothing) to a full valid option set. A known preset other than "custom" fills the fields the stored object leaves out; unknown values fall back to the preset, then to the game defaults. */
export function normalizeLook(raw) {
  const i = raw && typeof raw === "object" ? raw : {}, d = DATA.defaults, E = /** @type {Record<string, string[]>} */ (DATA.enums), R = /** @type {Record<string, [number, number]>} */ (/** @type {unknown} */ (DATA.ranges));
  const preset = pick(i.preset, E.preset, d.preset), base = { ...d, ...(DATA.presets[preset] || {}) }, out = /** @type {any} */ ({ preset });
  for (const k of LOOK_KEYS) {
    if (k === "preset") continue;
    out[k] = typeof d[k] === "boolean" ? bool(i[k], base[k]) : typeof d[k] === "number" ? size(i[k], R[k], base[k]) : pick(upgradeLookValue(k, i[k]), E[k], base[k]);
  }
  return /** @type {typeof DATA.defaults} */ (out);
}
/** A preset as a full option set (unknown id: the game look). */
export const presetLook = (id) => normalizeLook({ preset: id });

export const LABEL_H = 13, VALUE_H = 7, GAUGE_H = 16, INSIDE_PAD = 3, INSIDE_GAP = 3;
const ORDER = ["label", "value", "percent"];
/**
 * Where everything of one bar block goes, in px, relative to the block's top-left. look = a normalized look, k = scale of the game's pixels,
 * w = block width, labelW / valueW / percentW = the measured pixel widths of the label picture and of the value and percent text at scale k (0 = nothing to show).
 * Returns { w, h, pad, panel, gauge:{x,y,w,h,s}, label|value|percent: {x,y,s}|null } (s = size factor of that item).
 */
export function layoutBlock(look, { w, k, labelW = 0, valueW = 0, percentW = 0 }) {
  const gap = look.gap * k, pad = look.frame || look.outline || look.gradient !== "off" ? 2 * k : 0, gh = GAUGE_H * k * look.barHeight;
  const raw = { label: [labelW, LABEL_H * k, look.labelSize], value: [valueW, VALUE_H * k, look.valueSize], percent: [percentW, VALUE_H * k, look.valueSize] };
  const items = ORDER.map((n) => { const [iw, ih, s] = raw[n], pos = look[`${n}Pos`]; return pos !== "hidden" && iw > 0 ? { n, pos, s, w: iw * s, h: ih * s } : null; }).filter(Boolean);
  const at = (pos) => items.filter((i) => i.pos === pos), span = (list, g) => list.reduce((a, i) => a + i.w, 0) + Math.max(0, list.length - 1) * g;
  const above = at("above"), topH = Math.max(0, ...above.map((i) => i.h)), beside = at("beside");
  const left = beside.filter((i) => i.n === "label"), right = beside.filter((i) => i.n !== "label");
  const leftW = left.length ? span(left, gap) + gap : 0, rightW = right.length ? span(right, gap) + gap : 0, inner = Math.max(0, w - 2 * pad);
  const gx = pad + leftW, gw = Math.max(0, inner - leftW - rightW), gy = pad + (topH ? topH + gap : 0);
  const out = { w, h: gy + gh + pad, pad, panel: pad > 0 || look.gradient !== "off", gauge: { x: gx, y: gy, w: gw, h: gh, s: k * look.barHeight }, label: null, value: null, percent: null };
  const mid = (h) => gy + (gh - h) / 2, put = (i, x, y) => { out[i.n] = { s: i.s, x, y }; };
  // over the gauge: the name, the value right after it (its foot 1 px above the name's, as in the game), the percent at the right end
  let x = pad;
  for (const i of above) {
    const foot = pad + topH - i.h - (i.n !== "label" && above[0].n === "label" ? k : 0);
    if (i.n === "percent") put(i, pad + inner - i.w, pad + topH - i.h); else { put(i, x, Math.max(pad, foot)); x += i.w + gap; }
  }
  x = pad; for (const i of left) { put(i, x, mid(i.h)); x += i.w + gap; }
  x = gx + gw + gap; for (const i of right) { put(i, x, mid(i.h)); x += i.w + gap; }
  // on the gauge: three groups; all shrink alike when they are wider than the gauge
  const groups = ["inside-left", "inside-center", "inside-right"].map(at), used = groups.filter((g) => g.length);
  if (used.length) {
    const space = Math.max(0, gw - 2 * INSIDE_PAD * k), g = INSIDE_GAP * k, gaps = (used.length - 1) * g + used.reduce((a, l) => a + (l.length - 1) * g, 0), texts = used.flat().reduce((a, i) => a + i.w, 0);
    const fit = texts + gaps > space ? Math.max(0, space - gaps) / texts : 1;
    for (const i of used.flat()) { i.s = i.s * fit; i.w *= fit; i.h *= fit; }
    const [L, C, R] = groups, lw = span(L, g), cw = span(C, g), rw = span(R, g), x0 = gx + INSIDE_PAD * k, x1 = gx + gw - INSIDE_PAD * k;
    const lo = x0 + (L.length ? lw + g : 0), hi = x1 - (R.length ? rw + g : 0) - cw, cx = Math.max(lo, Math.min(hi, gx + (gw - cw) / 2));
    for (const [list, start] of [[L, x0], [C, cx], [R, x1 - rw]]) { let ix = start; for (const i of list) { put(i, ix, mid(i.h)); ix += i.w + g; } }
  }
  return out;
}
