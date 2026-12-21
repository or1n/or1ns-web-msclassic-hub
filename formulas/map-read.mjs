// Map reader (M11), pure core: one frame in, { id, name, street, confidence } or null out. Used by web/js/map-reader.mjs (in a worker).
// Steps: find the panel (cached by the caller via `panel`), read the two-line title by letter shapes, match the minimap picture with the
// extract's map sprites, combine. Nothing here touches the game: it only looks at pixels of the shared screen picture.
import { findPanel, titleCrop, pictureBox, crop, matchPicture, combine } from "./minimap-panel.mjs";
import { readMapTitle } from "./map-title-reader.mjs";

/** @typedef {{ maps: { id: number, name: string, street?: string }[], sprites: { id: number, w: number, h: number, sig: ArrayLike<number> }[] }} MapData */

/** Prepares the lookups once (sprite signatures become Float32Arrays). */
export function prepareMapData(maps, sprites) {
  return { maps, byId: new Map(maps.map((m) => [m.id, m])), sprites: (sprites || []).map((s) => ({ id: s.id, w: s.w, h: s.h, sig: Float32Array.from(s.sig) })) };
}

/**
 * @param {import("./minimap-panel.mjs").Img} frame the whole window picture
 * @param {ReturnType<typeof prepareMapData>} data
 * @param {{ panel?: ReturnType<typeof findPanel> }} [opt] a panel found earlier (skips the search; pass null to search)
 * @returns {{ panel: ReturnType<typeof findPanel>, read: null | { id: number, name: string, street: string, confidence: number, via: string }, candidates: number }}
 */
export function readMap(frame, data, opt = {}) {
  const panel = opt.panel || findPanel(frame);
  if (!panel) return { panel: null, read: null, candidates: 0 };
  const title = readMapTitle(titleCrop(frame, panel), data.maps), box = pictureBox(frame, panel);
  const matches = box && data.sprites.length ? matchPicture(crop(frame, box.x, box.y, box.w, box.h), data.sprites) : [];
  return { panel, read: combine(title.candidates, matches, data.byId), candidates: title.candidates.length };
}
