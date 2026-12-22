// Where the text or the key sits relative to the icon, as ONE choice (above, below, left, right, four corners, centre) plus a small nudge. Pure.
// Stored fields stay v4 (at, ox, oy in % of the icon); the layout puts the key INSIDE its point, so a key beside the icon is that point pushed out by its own size.
import { layoutElement } from "../../formulas/overlay-layout.mjs";

export const PLACES = [["top-left", "Top left"], ["above", "Above"], ["top-right", "Top right"], ["left", "Left"], ["centre", "Centre"], ["right", "Right"], ["bottom-left", "Bottom left"], ["below", "Below"], ["bottom-right", "Bottom right"]];
const SIDE = { above: ["top-center", 0, -1], below: ["bottom-center", 0, 1], left: ["middle-left", -1, 0], right: ["middle-right", 1, 0], centre: ["middle-center", 0, 0] };
const REF = { W: 1920, H: 1080 };
const r1 = (n) => Math.round(n * 10) / 10, lim = (n) => Math.max(-500, Math.min(500, r1(n)));

/** Side of the key box in % of the icon edge (0 for text: the layout already puts text outside). */
function outPct(el, part) {
  if (part !== "key") return 0;
  const size = el.parts.icon?.size ?? 4, k = el.parts.key;
  return k.match || k.size === "auto" ? ((el.parts.text?.size ?? 4) * 1.2 / size) * 100 : k.size ?? 45;
}
/** The stored { at, ox, oy } of a named place with no nudge. */
export function placeFields(el, part, name) {
  const [at, sx, sy] = SIDE[name] ?? [name, 0, 0], p = outPct(el, part);
  return { at, ox: lim(sx * p), oy: lim(sy * p) };
}
/** { name, x, y }: the place the part is at, and its nudge from it (% of the icon). */
export function placeOf(el, part) {
  const s = el.parts[part], name = Object.keys(SIDE).find((n) => SIDE[n][0] === s.at) ?? s.at, b = placeFields(el, part, name);
  return { name, x: r1((s.ox ?? 0) - b.ox), y: r1((s.oy ?? 0) - b.oy) };
}
export function setPlace(el, part, name, x = 0, y = 0) {
  const b = placeFields(el, part, name);
  Object.assign(el.parts[part], { at: b.at, ox: lim(b.ox + x), oy: lim(b.oy + y) });
}
/** Runs a size change and keeps the key at its named place with the same nudge. */
export function keepPlace(el, change) {
  const was = el.parts?.key ? placeOf(el, "key") : null;
  change();
  if (was && el.parts.key) setPlace(el, "key", was.name, was.x, was.y);
}
/** Runs a part move and shifts the element's screen offset so the ICON stays where it was (the layout anchors the box around all parts). */
export function keepIcon(el, change) {
  const at = () => layoutElement(el, REF).parts.icon;
  const a = layoutElement(el, REF), ia = at();
  change();
  const b = layoutElement(el, REF), ib = at();
  if (!ia || !ib) return;
  const col = ["left", "center", "right"].findIndex((c) => el.place.anchor.endsWith(c)), row = ["top", "middle", "bottom"].findIndex((c) => el.place.anchor.startsWith(c));
  const dx = (ia[0] - ib[0]) + (col / 2) * (b.w - a.w), dy = (ia[1] - ib[1]) + (row / 2) * (b.h - a.h);
  const c = (n) => Math.max(-100, Math.min(100, Math.round(n * 100) / 100));
  el.place.dx = c(el.place.dx + (dx / REF.W) * 100); el.place.dy = c(el.place.dy + (dy / REF.H) * 100);
}
