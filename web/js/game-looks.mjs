// Buff looks from the game's own pictures, for Maple Watch: every buff of the beginner and the 1st and 2nd jobs, and the buff items, is
// known without a recording. The hub lists them (/api/buffs/catalog: skill id, name, job, durations, picture); each is drawn the way the game
// draws it (frame, picture, shade 0..15, see formulas/buff-icons.mjs) and handed to the watcher as templates, like a recorded frame.
import { renderLook, buildBank, N } from "/formulas/buff-icons.mjs";

let loading = null;
const rgbaOf = (url) => new Promise((res) => {
  const im = new Image(); im.onload = () => { const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0); res({ w: im.width, h: im.height, rgba: x.getImageData(0, 0, im.width, im.height).data }); };
  im.onerror = () => res(null); im.src = url;
});
/** The catalog and the frame and shade pictures, once. */
export function gameLooks() {
  loading ??= (async () => {
    const cat = await fetch("/api/buffs/catalog").then((r) => (r.ok ? r.json() : null)).catch(() => null); if (!cat) return null;
    const [plate, ...shades] = await Promise.all([rgbaOf(cat.assets.plate), ...cat.assets.shades.map(rgbaOf)]);
    if (!plate || shades.some((s) => !s)) return null;
    const byName = new Map(), byId = new Map(); for (const e of [...cat.skills, ...cat.items]) { byId.set(e.id, e); if (!byName.has(e.name.toLowerCase())) byName.set(e.name.toLowerCase(), e); }
    return { cat, plate, shades, byName, byId, pics: new Map() };
  })();
  return loading;
}

/** The catalog entry of a buff of the preset: by its game id, else by its name. */
export const entryOf = (G, b) => (G ? (b.gameId && G.byId.get(b.gameId)) || G.byName.get(String(b.name || "").toLowerCase()) || null : null);

/** The length of a buff in seconds from the catalog: the longest level of a skill, or the item's own time. */
export const lengthOf = (e) => (e?.timeSec && typeof e.timeSec === "object" ? Math.max(0, ...Object.values(e.timeSec).map(Number)) : Number(e?.timeSec) || 0);

/** Templates for the watcher: the icon as the game draws it with no shade and at each of the 16 shade levels. left = an estimate; the digits give the real time. */
export async function templatesOf(G, e, duration) {
  if (!G || !e) return null;
  let pic = G.pics.get(e.id); if (!pic) { const im = await rgbaOf(e.icon); if (!im) return null; G.pics.set(e.id, pic = { im, ox: e.placeX, oy: e.placeY }); }
  const dur = duration || lengthOf(e), out = [];
  for (let k = -1; k < 16; k++) {
    const px = renderLook(G.plate, pic, G.shades, k), m = new Uint8Array(N * N).fill(1);
    out.push({ f: `game-${k}`, t: out.length, left: k < 0 ? dur : dur * (k + 1) / 16, w: N, g: px, m, src: null, game: true });
  }
  return out;
}

/** Every buff of the catalog at every shade, to tell which buff an icon is (formulas/buff-icons.mjs). Built once. */
export function gameBank(G) {
  G.bank ??= (async () => {
    const pics = []; for (const e of [...G.cat.skills, ...G.cat.items]) { let p = G.pics.get(e.id); if (!p) { const im = await rgbaOf(e.icon); if (!im) continue; G.pics.set(e.id, p = { im, ox: e.placeX, oy: e.placeY }); } pics.push({ id: e.id, name: e.name, im: p.im, ox: p.ox, oy: p.oy }); }
    return buildBank({ plate: G.plate, shades: G.shades, pics });
  })();
  return G.bank;
}
