// Damage range for 1st and 2nd job attacks, the pre-Big-Bang formulas the community uses (the inputs match henesys.gg's Damage Calculator:
// attack, damage %, level, weapon, main and secondary stat, weapon attack, mastery, critical rate and damage, monster).
// Served at /formulas/damage.mjs. Results are per hit, before random variance inside the range.
//
//   max = (main x multiplier + secondary) x W.ATT / 100
//   min = (main x multiplier x 0.9 x mastery + secondary) x W.ATT / 100
// Lucky Seven uses LUK only: max = LUK x 5 x W.ATT / 100, min = LUK x 2.5 x W.ATT / 100.
// Magic: max = ((M.ATT^2 / 1000 + M.ATT) / 30 + INT / 200) x spell attack, min the same with M.ATT x mastery x 0.9.
// Against a monster: weapon damage minus its W.DEF (0.5 of it at the top of the range, 0.6 at the bottom); higher-level monsters
// take 1% less per level they are above you. Critical hits add their % to the skill's damage %.

/** Weapon multipliers: main stat x this + secondary stat. swing/stab where it differs. */
export const WEAPONS = {
  "one-handed sword": { main: "str", sec: "dex", mult: 4.0 },
  "two-handed sword": { main: "str", sec: "dex", mult: 4.6 },
  "one-handed axe": { main: "str", sec: "dex", mult: 4.4, stab: 3.2 },
  "one-handed blunt weapon": { main: "str", sec: "dex", mult: 4.4, stab: 3.2 },
  "two-handed axe": { main: "str", sec: "dex", mult: 4.8, stab: 3.4 },
  "two-handed blunt weapon": { main: "str", sec: "dex", mult: 4.8, stab: 3.4 },
  spear: { main: "str", sec: "dex", mult: 5.0, swing: 3.0 },
  polearm: { main: "str", sec: "dex", mult: 5.0, stab: 3.0 },
  bow: { main: "dex", sec: "str", mult: 3.4 },
  crossbow: { main: "dex", sec: "str", mult: 3.6 },
  claw: { main: "luk", sec: "strdex", mult: 3.6 },
  dagger: { main: "luk", sec: "strdex", mult: 3.6 },          // a thief with a dagger
  "dagger (not thief)": { main: "str", sec: "dex", mult: 4.0 },
};

const sec = (w, s) => (w.sec === "strdex" ? (s.str || 0) + (s.dex || 0) : s[w.sec] || 0);

/** Weapon damage range { min, max } with no skill and no monster. stats: { str, dex, int, luk }, watk, mastery 0.1..0.6, motion 'swing'|'stab'. */
export function weaponRange({ weapon, stats, watk, mastery = 0.1, motion = null }) {
  const w = WEAPONS[weapon]; if (!w) throw new Error(`unknown weapon ${weapon}`);
  const mult = (motion && w[motion]) || w.mult, main = stats[w.main] || 0, s2 = sec(w, stats);
  return { max: ((main * mult + s2) * watk) / 100, min: ((main * mult * 0.9 * mastery + s2) * watk) / 100 };
}

export const luckySevenRange = ({ luk, watk }) => ({ max: (luk * 5 * watk) / 100, min: (luk * 2.5 * watk) / 100 });

/** Magic damage range for a spell with base attack `spell` (Magic Claw 40, Energy Bolt 30 ...). */
export function magicRange({ matk, int, spell, mastery = 0.1 }) {
  const f = (m) => ((m * m) / 1000 + m) / 30 + int / 200;
  return { max: f(matk) * spell, min: f(matk * mastery * 0.9) * spell };
}

/** A range against a monster: skill %, crit, monster W.DEF (or M.DEF for magic) and level. */
export function vsMonster(range, { skillPct = 100, critRate = 0, critPct = 0, mobDef = 0, mobLevel = 0, level = 0, magic = false } = {}) {
  const lv = Math.max(0, Math.min(1, 1 - 0.01 * Math.max(0, mobLevel - level)));
  const hit = (dmg, cut, pct) => Math.max(1, Math.floor((dmg - mobDef * cut) * lv * pct / 100));
  const cutMax = magic ? 0.5 : 0.5, cutMin = magic ? 0.6 : 0.6;
  const normal = { min: hit(range.min, cutMin, skillPct), max: hit(range.max, cutMax, skillPct) };
  const crit = critRate > 0 ? { min: hit(range.min, cutMin, skillPct + critPct), max: hit(range.max, cutMax, skillPct + critPct) } : null;
  const avg = (r) => (r.min + r.max) / 2;
  return { normal, crit, average: crit ? avg(normal) * (1 - critRate / 100) + avg(crit) * (critRate / 100) : avg(normal) };
}

/** Hits to kill a monster with `hp` at the average hit (and at the worst and best). */
export const hitsToKill = (hp, r) => ({ average: Math.ceil(hp / r.average), worst: Math.ceil(hp / r.normal.min), best: Math.ceil(hp / (r.crit || r.normal).max) });
