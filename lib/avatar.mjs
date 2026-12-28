// The character composer: places sprite parts by their joint points, orders them by the game's layer list (Base zmap.img), hides what
// caps and clothes cover (smap.img + info/vslot) and draws one picture. Pure: no files, no network (lib/avatar-store.mjs reads them).
//
// A part: { name, z, map: { joint: [x, y] }, ox, oy, width, height, rgba, owner, rank, vslot }
//   map points are relative to the part's origin; (ox, oy) is where that origin lies inside the picture.
//   rank: the equip's priority (0 = highest); body, head, hair and face have none and never hide anything.

/** Equip categories (item id / 10000) in the order they claim slots. */
const CAP = 100, LONGCOAT = 105, COAT = 104, PANTS = 106, CASH_WEAPON = 170;
const RANKS = [CAP, 101, 102, 103, LONGCOAT, COAT, PANTS, 107, 108, 110, 109];
export const categoryOf = (id) => Math.floor(id / 10000);
export const isWeapon = (id) => { const c = categoryOf(id); return c >= 130 && c < 150; };
const rankOf = (id) => { const i = RANKS.indexOf(categoryOf(id)); return i < 0 ? RANKS.length : i; };

/** What is drawn for a list of worn ids: one per category, an overall replaces top and bottom, a cash weapon covers the weapon's look. */
export function chooseEquips(ids) {
  const byCat = new Map();
  let weapon = null, cash = null;
  for (const id of ids) {
    const cat = categoryOf(id);
    if (cat === CASH_WEAPON) cash ??= id;
    else if (isWeapon(id)) weapon ??= id;
    else if (!byCat.has(cat)) byCat.set(cat, id);
  }
  if (byCat.has(LONGCOAT)) { byCat.delete(COAT); byCat.delete(PANTS); }
  /** @type {Array<{ id: number, rank: number, cover?: number | null }>} */
  const list = [...byCat.values()].sort((a, b) => rankOf(a) - rankOf(b)).map((id) => ({ id, rank: rankOf(id) }));
  if (weapon) list.push({ id: weapon, rank: RANKS.length, cover: cash });
  return list;
}

const codesOf = (s) => String(s || "").match(/../g) ?? [];

/** Slot code -> rank of the highest equip that claims it. */
export function claimedSlots(equips) {
  const claims = new Map();
  for (const e of equips) for (const code of codesOf(e.vslot)) if (!claims.has(code) || e.rank < claims.get(code)) claims.set(code, e.rank);
  return claims;
}

/** A part is hidden when every slot of its layer is taken by an equip of higher priority than its owner. */
export function isHidden(part, smap, claims) {
  const codes = codesOf(smap[part.z]);
  if (!codes.length) return false;
  const own = part.rank ?? Infinity;
  return codes.every((c) => claims.has(c) && claims.get(c) < own);
}

const JOINTS = ["brow", "neck", "navel", "hand", "handMove"];

/** Gives every part its top-left corner. The first part (the body) stands at (0, 0); each other hangs on a joint already placed. */
export function placeParts(parts) {
  if (!parts.length) return [];
  const joints = new Map(), placed = [];
  const put = (part, x, y) => {
    for (const [k, v] of Object.entries(part.map || {})) if (!joints.has(k)) joints.set(k, [x + v[0], y + v[1]]);
    placed.push({ ...part, x: x - part.ox, y: y - part.oy });
  };
  put(parts[0], 0, 0);
  let todo = parts.slice(1);
  for (let moved = true; moved && todo.length;) {
    moved = false;
    todo = todo.filter((part) => {
      const joint = JOINTS.find((j) => part.map?.[j] && joints.has(j));
      if (!joint) return true;
      const at = joints.get(joint);
      put(part, at[0] - part.map[joint][0], at[1] - part.map[joint][1]);
      moved = true;
      return false;
    });
  }
  return placed;
}

/** Back to front: zmap lists the front layer first. A layer the list does not know is drawn on top. */
export function orderParts(parts, zmap) {
  const at = new Map(zmap.map((z, i) => [z, i]));
  const depth = (p) => (at.has(p.z) ? at.get(p.z) : -1);
  return parts.map((p, i) => [p, i]).sort((a, b) => depth(b[0]) - depth(a[0]) || a[1] - b[1]).map(([p]) => p);
}

/** Source-over of one picture onto the canvas; pixels outside are dropped. */
function blit(out, width, height, part, dx, dy) {
  for (let y = 0; y < part.height; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= height) continue;
    for (let x = 0; x < part.width; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= width) continue;
      const s = (y * part.width + x) * 4, a = part.rgba[s + 3];
      if (!a) continue;
      const d = (ty * width + tx) * 4, da = out[d + 3];
      if (a === 255 || !da) { out[d] = part.rgba[s]; out[d + 1] = part.rgba[s + 1]; out[d + 2] = part.rgba[s + 2]; out[d + 3] = a; continue; }
      const sa = a / 255, ba = (da / 255) * (1 - sa), oa = sa + ba;
      for (let c = 0; c < 3; c++) out[d + c] = Math.round((part.rgba[s + c] * sa + out[d + c] * ba) / oa);
      out[d + 3] = Math.round(oa * 255);
    }
  }
}

/**
 * Parts (body first) -> { rgba, width, height } or null when nothing is left to draw.
 * frame: { left, top, right, bottom } around the body's origin keeps the picture the same size from one outfit to the next (it grows
 * when a part reaches further); without a frame the picture is cropped to what is drawn, plus `pad`.
 */
export function compose(parts, { zmap, smap, equips = [], frame = null, pad = 0 }) {
  const claims = claimedSlots(equips);
  const draw = orderParts(placeParts(parts).filter((p) => !isHidden(p, smap, claims)), zmap);
  if (!draw.length) return null;
  let left = frame?.left ?? Infinity, top = frame?.top ?? Infinity, right = frame?.right ?? -Infinity, bottom = frame?.bottom ?? -Infinity;
  for (const p of draw) {
    left = Math.min(left, p.x - pad); top = Math.min(top, p.y - pad);
    right = Math.max(right, p.x + p.width + pad); bottom = Math.max(bottom, p.y + p.height + pad);
  }
  if (frame) { const half = Math.max(-left, right); left = -half; right = half; }   // the body stays in the middle
  const width = right - left, height = bottom - top;
  const rgba = Buffer.alloc(width * height * 4);
  for (const p of draw) blit(rgba, width, height, p, p.x - left, p.y - top);
  return { rgba, width, height };
}
