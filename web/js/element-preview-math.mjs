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
export function applyBoxes(doc, boxes, origin, bounds, scales = {}) {
  for (const [id, box] of Object.entries(boxes)) {
    const o = origin[id], target = id.startsWith("g:") ? doc.groups.find((g) => g.id === id.slice(2)) : doc.elements.find((e) => e.id === id); if (!target) continue;
    const off = offsetFromAnchor(box, an(target.place.anchor), bounds); target.place.dx = Math.max(-100, Math.min(100, r2(off.dx))); target.place.dy = Math.max(-100, Math.min(100, r2(off.dy)));
    if (o && o.w > 0 && Math.abs(box.w - o.w) > 0.5) {
      const k = box.w / o.w, members = id.startsWith("g:") ? doc.elements.filter((e) => e.group === id.slice(2)) : [target];
      for (const m of members) m.scale = Math.max(0.1, Math.min(10, r2((scales[m.id] ?? m.scale) * k)));
    }
  }
}
