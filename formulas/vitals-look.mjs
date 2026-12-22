// The vitals bar look (element.look.*): option set, presets and the pure layout of one bar block. Pure, no I/O.
// Options and presets live in vitals-look.json (the editor is built from it); MWatch Core/PanelLayouts.cs (VitalsLook) has the same maths,
// checked against vitals-look-vectors.json on both sides.
import DATA from "./vitals-look.json" with { type: "json" };

export const LOOK = DATA;
export const LOOK_KEYS = Object.keys(DATA.defaults);
const bool = (v, d) => (typeof v === "boolean" ? v : d), pick = (v, list, d) => (list.includes(v) ? v : d), whole = (v, [lo, hi], d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Any stored look (or nothing) to a full valid option set. A known preset other than "custom" fills the fields the stored object leaves out; unknown values fall back to the preset, then to the game defaults. */
export function normalizeLook(raw) {
  const i = raw && typeof raw === "object" ? raw : {}, d = DATA.defaults, E = DATA.enums, R = /** @type {Record<string, [number, number]>} */ (/** @type {unknown} */ (DATA.ranges)), preset = pick(i.preset, E.preset, d.preset), base = { ...d, ...(DATA.presets[preset] || {}) };
  return { preset, frame: bool(i.frame, base.frame), outline: bool(i.outline, base.outline), gradient: pick(i.gradient, E.gradient, base.gradient), labelPos: pick(i.labelPos, E.labelPos, base.labelPos), valuePos: pick(i.valuePos, E.valuePos, base.valuePos), percentPos: pick(i.percentPos, E.percentPos, base.percentPos),
    labelSize: whole(i.labelSize, R.labelSize, base.labelSize), valueSize: whole(i.valueSize, R.valueSize, base.valueSize), barHeight: whole(i.barHeight, R.barHeight, base.barHeight), gap: whole(i.gap, R.gap, base.gap), stripes: bool(i.stripes, base.stripes) };
}
/** A preset as a full option set (unknown id: the game look). */
export const presetLook = (id) => normalizeLook({ preset: id });

export const LABEL_H = 13, VALUE_H = 7, GAUGE_H = 16;
/**
 * Where everything of one bar block goes, in px, relative to the block's top-left. look = a normalized look, k = whole-number scale of the game's pixels,
 * w = block width, labelW / valueW / percentW = the measured pixel widths of the label picture and of the value and percent text (0 when hidden).
 * Returns { w, h, pad, panel, gauge:{x,y,w,h,s}, label|value|percent: {x,y,s}|null } (s = whole-number scale of that item).
 */
export function layoutBlock(look, { w, k, labelW = 0, valueW = 0, percentW = 0 }) {
  const gap = look.gap * k, pad = look.frame || look.outline || look.gradient !== "off" ? 2 * k : 0, lh = LABEL_H * k * look.labelSize, vh = VALUE_H * k * look.valueSize, gh = GAUGE_H * k * look.barHeight;
  const hasL = look.labelPos !== "hidden", hasV = look.valuePos !== "hidden" && valueW > 0, hasP = look.percentPos !== "hidden" && percentW > 0;
  const lw = hasL ? labelW * look.labelSize : 0, vw = hasV ? valueW * look.valueSize : 0, pw = hasP ? percentW * look.valueSize : 0;
  const topItems = [hasL && look.labelPos === "above" ? lh : 0, hasV && look.valuePos === "above" ? vh : 0, hasP && look.percentPos === "top" ? vh : 0], topH = Math.max(...topItems);
  const leftW = hasL && look.labelPos === "left" ? lw + gap : 0, rightW = hasV && look.valuePos === "right" ? vw + gap : 0, inner = Math.max(0, w - 2 * pad), gx = pad + leftW, gw = Math.max(0, inner - leftW - rightW), gy = pad + (topH ? topH + gap : 0);
  const mid = (h) => gy + (gh - h) / 2, inX = 3 * k, out = { w, h: gy + gh + pad, pad, panel: pad > 0 || look.gradient !== "off", gauge: { x: gx, y: gy, w: gw, h: gh, s: k * look.barHeight }, label: null, value: null, percent: null };
  if (hasL) out.label = { s: look.labelSize, ...(look.labelPos === "inside" ? { x: gx + inX, y: mid(lh) } : look.labelPos === "left" ? { x: pad, y: mid(lh) } : { x: pad, y: pad + (topH - lh) } ) };
  const labelEnd = hasL && look.labelPos === "above" ? pad + lw + gap : pad;
  const aboveY = pad + (topH - vh) - (hasL && look.labelPos === "above" ? k : 0);   // small value sits 1 px above the label baseline, as in the game
  if (hasV) out.value = { s: look.valueSize, ...(look.valuePos === "inside" ? { x: gx + gw - inX - vw - (hasP && look.percentPos === "inside" ? pw + gap : 0), y: mid(vh) } : look.valuePos === "right" ? { x: gx + gw + gap, y: mid(vh) } : { x: labelEnd, y: aboveY }) };
  if (hasP) out.percent = { s: look.valueSize, ...(look.percentPos === "inside" ? { x: gx + gw - inX - pw, y: mid(vh) } : look.percentPos === "top" ? { x: pad + inner - pw, y: pad + (topH - vh) } : { x: (out.value ? out.value.x + vw + gap : labelEnd), y: out.value ? out.value.y : pad + (topH - vh) }) };
  return out;
}
