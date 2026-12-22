// Dragging the key or the text of the selected alert in the preview: each is its own canvas item ("part:<name>:<id>"); the icon stays put.
import { keepIcon } from "/hub/js/element-place.mjs";

const PARTS = [["text", "Text"], ["key", "Key"]];
export const isPartItem = (id) => typeof id === "string" && id.startsWith("part:");
/** { "part:key:<id>": { box, label, id, name, ox, oy, icon } } for the drawn text and key of one element. */
export function partItems(doc, el, layout) {
  const out = {}, L = el && layout[el.id]; if (!L?.parts.icon) return out;
  for (const [name, label] of PARTS) {
    const b = L.parts[name]; if (!b || el.parts[name]?.on === false) continue;
    out[`part:${name}:${el.id}`] = { box: { x: b[0], y: b[1], w: b[2], h: b[3] }, label: `${label} (drag)`, id: el.id, name, ox: el.parts[name].ox, oy: el.parts[name].oy, icon: L.parts.icon[2] };
  }
  return out;
}
/** Writes a drag into ox / oy (% of the icon), measured from where the drag began. */
export function movePart(store, start, boxes) {
  const r = (n) => Math.max(-500, Math.min(500, Math.round(n * 10) / 10));
  for (const [key, box] of Object.entries(boxes)) {
    const s = start[key]; if (!s) continue;
    store.mutate(`Move ${key}`, (d) => {
      const el = d.elements.find((x) => x.id === s.id); if (!el) return;
      keepIcon(el, () => { el.parts[s.name].ox = r(s.ox + ((box.x - s.box.x) / s.icon) * 100); el.parts[s.name].oy = r(s.oy + ((box.y - s.box.y) / s.icon) * 100); });
    });
  }
}
