// The ONE configurable vitals panel (docs/OVERLAY-UX.md): show { hp, mp, exp, details, map, buffs } on/off, details = the info rows, buffsAttach, order.
// Older documents had one panel per thing (content: exp-bar | hp-bar | mp-bar | bars | info | buffs, info.rows, attach.buffs). showFrom() reads either;
// mirrors() writes the old fields back (derived, read-only for old clients and the frozen vectors). Pure.
export const SHOW_KEYS = ["hp", "mp", "exp", "details", "map", "buffs"];
export const DETAIL_ROWS = ["perhour", "gained", "levelups", "ttl", "left", "session"];
export const BUFFS_ATTACH = ["above", "below", "alone"];
export const PANEL_ORDER = ["bars-first", "details-first"];
const ALL_ROWS = [...DETAIL_ROWS, "map"], isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const bool = (v, d) => (typeof v === "boolean" ? v : d), uniq = (l, ok) => (Array.isArray(l) ? l : []).filter((x, n, a) => ok.includes(x) && a.indexOf(x) === n);
const pick = (v, list, d) => (list.includes(v) ? v : d);

/** { show, details, buffsAttach, order } from a raw panel: the new fields when `show` is there, else derived from content / info.rows / attach.buffs. */
export function showFrom(i) {
  const order = pick(i.order, PANEL_ORDER, "bars-first");
  if (isObj(i.show)) {
    const s = i.show, show = { hp: bool(s.hp, true), mp: bool(s.mp, true), exp: bool(s.exp, true), details: bool(s.details, false), map: bool(s.map, false), buffs: bool(s.buffs, false) };
    return { show, details: uniq(i.details, DETAIL_ROWS), buffsAttach: pick(i.buffsAttach, BUFFS_ATTACH, "above"), order };
  }
  const c = ["exp-bar", "hp-bar", "mp-bar", "bars", "info", "buffs"].includes(i.content) ? i.content : "bars", rows = uniq(isObj(i.info) ? i.info.rows : [], ALL_ROWS), details = rows.filter((r) => r !== "map");
  const a = isObj(i.attach) ? i.attach.buffs : "off", map = rows.includes("map");
  const show = { hp: c === "hp-bar" || c === "bars", mp: c === "mp-bar" || c === "bars", exp: c === "exp-bar" || c === "bars", details: details.length > 0, map, buffs: c === "buffs" || (a !== undefined && a !== "off") };
  if (c === "info" && !map && !details.length) show.details = true;
  return { show, details, buffsAttach: c === "buffs" ? "alone" : a === "alone-top" ? "alone" : a === "below" ? "below" : "above", order };
}
/** The old fields, derived: content, info { rows, labels }, attach { buffs }. */
export function mirrors(p, labels = true) {
  const bars = ["hp", "mp", "exp"].filter((k) => p.show[k]), others = p.show.details || p.show.map;
  const content = bars.length > 1 ? "bars" : bars.length === 1 ? `${bars[0]}-bar` : p.show.buffs && !others ? "buffs" : "info";
  const rows = [...(p.show.details ? p.details : []), ...(p.show.map ? ["map"] : [])];
  return { content, info: { rows, labels }, attach: { buffs: p.show.buffs && (bars.length || others) ? (p.buffsAttach === "alone" ? "alone-top" : p.buffsAttach) : "off" } };
}
