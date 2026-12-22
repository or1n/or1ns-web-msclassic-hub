// Map name from either layout of the game's minimap title, decided per frame (Overlay spec D2):
//  - open panel ("MINI MAP" header, street on line 1 and map on line 2 in white): map-read.mjs readMap, panel built from the WORLD tab;
//  - closed bar ("Street : Map" in black on a light bar), also what maps without a minimap show: map-title-closed.mjs.
import { readMap } from "./map-read.mjs";
import { TAB_W } from "./minimap-panel.mjs";
import { findTitleLayout, readClosedTitle, prepareClosedIndex } from "./map-title-closed.mjs";

/** @typedef {ReturnType<typeof import("./map-read.mjs").prepareMapData> & { closed?: ReturnType<typeof prepareClosedIndex> }} AnyData */

/** The open panel's geometry from its WORLD tab: the leftmost white pixel of the title field on the tab's centre row is the left edge ([-] [+] buttons sit between field and tab). */
export function panelFromTab(img, tab) {
  const u = tab.w / TAB_W, row = tab.y + Math.floor(tab.h / 2), W = img.width, d = img.data; let left = -1;
  for (let x = 0; x < tab.x; x++) { const i = (row * W + x) * 4; if (d[i] >= 250 && d[i + 1] >= 250 && d[i + 2] >= 248) { left = x; break; } }
  if (left < 0) left = Math.max(0, tab.x - Math.round(60 * u));
  return { x: Math.max(0, Math.round(left - 1.5 * u)), y: Math.max(0, Math.round(tab.y - 8 * u)), right: Math.round(tab.x + tab.w + 6.5 * u), scale: u, tab };
}

/**
 * @param {import("./minimap-panel.mjs").Img} frame the whole window picture
 * @param {AnyData} data prepareMapData(...) result; data.closed is built on first use
 * @param {{ maxFrac?: number }} [opt]
 * @returns {{ layout: "open" | "closed" | null, panel: any, bar: any, read: null | { id: number, name: string, street: string, confidence: number, via: string }, candidates: number }}
 */
export function readAnyMap(frame, data, opt = {}) {
  const lay = findTitleLayout(frame, opt.maxFrac);
  if (!lay) return { layout: null, panel: null, bar: null, read: null, candidates: 0 };
  if (lay.layout === "open") { const panel = panelFromTab(frame, lay.tab), r = readMap(frame, data, { panel }); return { layout: "open", panel: r.panel, bar: null, read: r.read, candidates: r.candidates }; }
  data.closed = data.closed || prepareClosedIndex(data.maps);
  const c = readClosedTitle(frame, data.closed, { bar: { ...lay.box, orange: lay.tab } });
  return { layout: "closed", panel: null, bar: c.bar, read: c.read, candidates: c.read ? 1 : 0 };
}
