// Which buff is this icon, and how far has its grey shade run? From the game's own pictures, no recording by the player.
// A buff icon on screen is: the frame (UI/BuffIcon/IconBase), the skill or item picture on it, and over it a translucent shade
// (UI/SkillIcon/CoolTime/0..15) that covers less and less as the buff runs out. The countdown digits are drawn on top (see countdown.mjs),
// so the cells a detected digit covers (countdown.mjs, digitCells) are left out when two pictures are compared; everything else counts. Pure: pictures come in as { w, h, rgba }.
export const N = 32;

function over(dst, src, ox, oy) {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const X = x + ox, Y = y + oy; if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
    const i = (y * src.w + x) * 4, a = src.rgba[i + 3] / 255; if (!a) continue;
    const o = (Y * N + X) * 3; for (let c = 0; c < 3; c++) dst[o + c] = dst[o + c] * (1 - a) + src.rgba[i + c] * a;
  }
}

/** One look: the frame, the picture at its place, then shade k (0..15 = how much of the shade is left; -1 = none). */
export function renderLook(plate, pic, shades, k) {
  const px = new Float32Array(N * N * 3); over(px, plate, 0, 0); over(px, pic.im, pic.ox, pic.oy); if (k >= 0) over(px, shades[k], 0, 0); return px;
}

const ALL = Array.from({ length: N * N }, (_, k) => k);

/**
 * Every buff picture at every shade, ready to compare with.
 * @param {{ plate: any, shades: any[], pics: { id: number, name: string, im: any, ox: number, oy: number }[] }} assets
 * ox, oy: where the picture's top-left sits on the 32 x 32 frame (a skill picture at 0, 0; an item picture at -originX, 32 - originY).
 */
export function buildBank(assets) {
  const looks = [], groups = new Map();
  for (const pic of assets.pics) {
    const base = renderLook(assets.plate, pic, assets.shades, -1), key = ALL.map((q) => `${Math.round(base[q * 3] / 8)},${Math.round(base[q * 3 + 1] / 8)},${Math.round(base[q * 3 + 2] / 8)}`).join(";");
    // two buffs that draw the same picture cannot be told apart by looking (the four stat potions): they share a group
    if (!groups.has(key)) groups.set(key, { id: groups.size, names: [] }); const g = groups.get(key); g.names.push(pic.name);
    for (let k = -1; k < 16; k++) looks.push({ id: pic.id, name: pic.name, group: g.id, k, px: k === -1 ? base : renderLook(assets.plate, pic, assets.shades, k) });
  }
  return { looks, groups: [...groups.values()], groupOf: new Map(looks.map((l) => [l.id, l.group])) };
}


/**
 * Compares a 32 x 32 patch (Float32Array of r, g, b per game pixel) with every look.
 * Returns the buffs ranked by their best look: [{ id, name, group, k, err }], err = mean difference per colour (0 = identical).
 */
export function matchIcon(patch, bank, exclude = null) {
  const cells = exclude && exclude.size ? ALL.filter((q) => !exclude.has(q)) : ALL, best = new Map();
  for (const l of bank.looks) {
    let e = 0; for (const q of cells) for (let c = 0; c < 3; c++) e += Math.abs(patch[q * 3 + c] - l.px[q * 3 + c]);
    e /= cells.length * 3; const cur = best.get(l.group);
    if (!cur || e < cur.err) best.set(l.group, { id: l.id, name: l.name, group: l.group, k: l.k, err: e });
  }
  return [...best.values()].sort((a, b) => a.err - b.err);
}

/** The best buff and how sure: margin = how much worse the second group fits. */
export function identify(patch, bank, exclude = null) {
  const r = matchIcon(patch, bank, exclude); if (!r.length) return null;
  return { ...r[0], margin: r[1] ? r[1].err - r[0].err : Infinity, names: bank.groups[r[0].group].names };
}

/**
 * Follows one icon from look to look. The skill is not decided again from nothing each time: while the previous look's buff still fits
 * nearly as well as the best one, and its shade has only gone down (or stayed) since, it is kept. A different buff has to fit clearly
 * better; a shade that jumps back up means the buff was used again, which is allowed when the picture is still the same.
 * prev = the result of the last call ({ group, k, ... }) or null. keep: how much worse (mean colour difference) the old buff may fit.
 */
export function identifyTracked(patch, bank, exclude = null, prev = null, keep = 1.5) {
  const ranked = matchIcon(patch, bank, exclude); if (!ranked.length) return null;
  const best = ranked[0], old = prev ? ranked.find((r) => r.group === prev.group) : null;
  const same = old && old.group !== best.group && old.err - best.err < keep && old.k <= prev.k + 1;
  const pick = same ? old : best, second = ranked.find((r) => r.group !== pick.group);
  return { ...pick, margin: second ? second.err - pick.err : Infinity, names: bank.groups[pick.group].names, kept: !!same };
}

/**
 * Is this patch the buff with this id? Yes when that buff fits the patch about as well as the best buff of all (slack: how much worse it may fit, in mean
 * colour difference; noise moves every buff's fit together, so the gap stays) and fits it at all (maxErr). A neighbour that slid into the slot, a look-alike or an
 * empty slot is not it.
 * Used by Maple Watch to confirm an icon it thinks it found, and to notice when it is gone.
 */
export function isThisBuff(patch, bank, id, exclude = null, slack = 2.5, maxErr = 80) {
  const group = bank.groupOf.get(id); if (group == null) return true;                 // not a buff the game knows: no second opinion
  const ranked = matchIcon(patch, bank, exclude), own = ranked.find((r) => r.group === group);
  return !!own && own.err <= ranked[0].err + slack && own.err < maxErr;
}
