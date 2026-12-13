// Pure game rules used by the extractor (tested in wz-reader.test.mjs).

// Equip stat variance. The client files hold only the base ("clean") stat; the roll happens on the
// server. Rule used: each stat rolls a whole number uniformly in [base - d, base + d] with
// d = floor(base / 10) + 1, and the result never goes below 0.
// average = exact mean of that clamped uniform distribution.
export function statRange(base) {
  const d = Math.floor(base / 10) + 1;
  const min = Math.max(0, base - d), max = base + d;
  let sum = 0;
  for (let v = base - d; v <= max; v++) sum += Math.max(0, v);
  return { base, min, max, average: Math.round((sum / (2 * d + 1)) * 100) / 100, spread: d };
}

// Equip category by the first 3 digits of an equip id (floor(id / 10000)).
export const EQUIP_CATEGORY = {
  100: 'Hat', 101: 'Face Accessory', 102: 'Eye Accessory', 103: 'Earrings', 104: 'Top', 105: 'Overall',
  106: 'Bottom', 107: 'Shoes', 108: 'Gloves', 109: 'Shield', 110: 'Cape', 111: 'Ring', 112: 'Pendant',
  113: 'Belt', 114: 'Medal', 130: 'One-Handed Sword', 131: 'One-Handed Axe', 132: 'One-Handed Blunt Weapon',
  133: 'Dagger', 137: 'Wand', 138: 'Staff', 140: 'Two-Handed Sword', 141: 'Two-Handed Axe',
  142: 'Two-Handed Blunt Weapon', 143: 'Spear', 144: 'Polearm', 145: 'Bow', 146: 'Crossbow', 147: 'Claw',
  148: 'Knuckle', 149: 'Gun', 180: 'Pet Equipment',
};

// Scroll id 204ABCC -> equip category: floor(id / 100) % 1000 - 300 (2040000 -> 100 Hat,
// 2043103 -> 131 One-Handed Axe). 2048xxx are pet-equipment scrolls, 2049xxx are special scrolls.
export function scrollTarget(id) {
  const group = Math.floor(id / 1000) % 100; // 40..49
  if (group === 48) return { category: 180, name: 'Pet Equipment', equipIdPrefix: 180 };
  if (group === 49) return { category: null, name: 'Special (any equip)', equipIdPrefix: null };
  const cat = (Math.floor(id / 100) % 1000) - 300;
  return { category: cat, name: EQUIP_CATEGORY[cat] ?? 'Unknown', equipIdPrefix: cat };
}

// elemAttr like "F2I3" -> { fire: 'strong', ice: 'weak' }.
// Letters: F fire, I ice, L lightning, S poison, H holy, D dark, P physical.
// Digits: 1 immune, 2 strong (resist), 3 weak.
const ELEM = { F: 'fire', I: 'ice', L: 'lightning', S: 'poison', H: 'holy', D: 'dark', P: 'physical' };
const LVL = { 1: 'immune', 2: 'strong', 3: 'weak' };
export function parseElemAttr(s) {
  const out = {};
  if (typeof s !== 'string') return out;
  for (const [, l, n] of s.matchAll(/([A-Z])([0-9])/g)) out[ELEM[l] ?? l] = LVL[n] ?? Number(n);
  return out;
}

// Numeric scalar fields of a node.
export function scalars(node) {
  const o = {};
  for (const [k, v] of Object.entries(node || {})) if (typeof v === 'number' || typeof v === 'boolean') o[k] = v;
  return o;
}

// Plain JSON copy without canvases, sounds, links and pixel headers. Vectors become {x, y}.
export function clean(node) {
  if (node == null || typeof node !== 'object') return node;
  if (node._type === 'Vector') return { x: node.x, y: node.y };
  if (node._type) return undefined;
  const o = {};
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('_')) continue;
    const c = clean(v);
    if (c === undefined) continue;
    if (c && typeof c === 'object' && !Object.keys(c).length) continue;
    o[k] = c;
  }
  return o;
}
