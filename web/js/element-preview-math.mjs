// Pure maths for the Alerts / Vitals preview: which boxes the canvas offers for selection, and what a drag changes in the document.
// Items are elements placed by themselves (id) and merged groups (one block, id "g:<group>"). Boxes are { x, y, w, h } in preview px.
import { offsetFromAnchor, anchorName } from "../../../../../shared/js/anchor-box.mjs";

// Stored anchors say "middle-center"; the anchor maths says "center".
const an = (a) => anchorName(a === "middle-center" ? "center" : a);

const r2 = (v) => Math.round(v * 100) / 100;
const toBox = (b) => ({ x: b[0], y: b[1], w: b[2], h: b[3] });
export const groupItemId = (gid) => "g:" + gid;
/** The group of an element when its group is merged, else null. */
export const mergedGroupOf = (doc, el) => { const g = doc.groups.find((x) => x.id === el.group); return g && g.mode === "merged" ? g : null; };
/** Items to select on the canvas: { id: box } for the elements in `layout` ({ [elementId]: { box:[x,y,w,h] } } from layoutDocument). */
export function itemBoxes(doc, layout, kind) {
  const out = {}, merged = {};
  for (const el of doc.elements) {
    const e = layout[el.id]; if (!e || el.on === false || (kind && el.kind !== kind)) continue;
    const g = mergedGroupOf(doc, el), b = toBox(e.box);
    if (!g) { out[el.id] = b; continue; }
    const u = merged[g.id];
    merged[g.id] = u ? { x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), w: Math.max(u.x + u.w, b.x + b.w) - Math.min(u.x, b.x), h: Math.max(u.y + u.h, b.y + b.h) - Math.min(u.y, b.y) } : b;
  }
  for (const [gid, b] of Object.entries(merged)) out[groupItemId(gid)] = b;
  return out;
}
/** The canvas item an element belongs to (its own id, or its merged group's). */
export const itemOf = (doc, el) => (el ? (mergedGroupOf(doc, el) ? groupItemId(el.group) : el.id) : null);
/** The anchor name the machine resizes from: the element's or group's place anchor. */
export function anchorOfItem(doc, id) {
  if (id.startsWith("g:")) return an(doc.groups.find((g) => g.id === id.slice(2))?.place.anchor);
  return an(doc.elements.find((e) => e.id === id)?.place.anchor);
}
/** Writes boxes from a drag into the document (draft). `origin` = the boxes at drag start: a size change becomes `scale`, a move becomes anchor + dx/dy. */
/**
 * A resize keeps the shape of the picture (it is a scale), so the box the drag asked for is fitted to the origin's shape on the axis that changed more;
 * the edge or corner opposite the handle stays where it was (`fitResize`, pure, tested), and the anchor offset is written from that fitted box.
 */
export function fitResize(o, box, min = 8) {
  const e = 0.01, lm = Math.abs(box.x - o.x) > e, rm = Math.abs(box.x + box.w - o.x - o.w) > e, tm = Math.abs(box.y - o.y) > e, bm = Math.abs(box.y + box.h - o.y - o.h) > e;
  if (!(Math.abs(box.w - o.w) > 0.5 || Math.abs(box.h - o.h) > 0.5) || o.w <= 0 || o.h <= 0) return box;
  const kw = box.w / o.w, kh = box.h / o.h, k = Math.max(min / Math.min(o.w, o.h), Math.abs(kw - 1) >= Math.abs(kh - 1) ? kw : kh), w = o.w * k, h = o.h * k;
  const at = (a0, a1, size, lo, hi, c0, c1) => (lo && !hi ? a1 - size : hi && !lo ? a0 : lo && hi ? (c0 + c1) / 2 - size / 2 : a0);
  return { x: at(o.x, o.x + o.w, w, lm, rm, box.x, box.x + box.w), y: at(o.y, o.y + o.h, h, tm, bm, box.y, box.y + box.h), w, h };
}
export function applyBoxes(doc, boxes, origin, bounds, scales = {}) {
  for (const [id, raw] of Object.entries(boxes)) {
    const o = origin[id], target = id.startsWith("g:") ? doc.groups.find((g) => g.id === id.slice(2)) : doc.elements.find((e) => e.id === id); if (!target) continue;
    const box = o ? fitResize(o, raw) : raw;
    const off = offsetFromAnchor(box, an(target.place.anchor), bounds); target.place.dx = Math.max(-100, Math.min(100, r2(off.dx))); target.place.dy = Math.max(-100, Math.min(100, r2(off.dy)));
    if (o && o.w > 0 && Math.abs(box.w - o.w) > 0.5) {
      const k = box.w / o.w, members = id.startsWith("g:") ? doc.elements.filter((e) => e.group === id.slice(2)) : [target];
      for (const m of members) m.scale = Math.max(0.1, Math.min(10, r2((scales[m.id] ?? m.scale) * k)));
    }
  }
}
/** The preview plays an alert's effects again and again: appear, stay 3 s, leave, pause. Returns when this round began and when it leaves
 *  (ms, same clock as t), or null when there is nothing to replay (no appear and no leave effect: the loop effect runs by itself). */
export function effectCycle(anim, t) {
  const start = anim?.start && anim.start.kind !== "none" ? anim.start.ms ?? 0 : 0, finish = anim?.finish && anim.finish.kind !== "none" ? anim.finish.ms ?? 0 : 0;
  if (!start && !finish) return null;
  const hold = 3000, period = start + hold + finish + (finish ? 600 : 0), t0 = t - (((t % period) + period) % period);
  return { t0, finishAt: finish ? t0 + start + hold : null };
}
