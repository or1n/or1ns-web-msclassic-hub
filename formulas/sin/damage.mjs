// Assassin (Sin) damage per star throw, as the workbook "Assassin_damage_planner.xlsx" computes it (Inputs tab).
// Source of the formula: the workbook's Inputs tab, which cites the meowdb damage guide (credit: Slash).
// meowdb asks for permission and credit before its data is used; see CREDITS.md. Constants live in DEFAULTS.
import { weaponHit } from "../damage.mjs";

export const DEFAULTS = {
  attackPower: 30,        // Inputs C8: 20 Claw Mastery + 10 Warrior Potion
  clawMastery: 0.77,      // Inputs C10 (meowdb, max Claw Mastery)
  starMultiplier: 2.5,    // Inputs C11 (meowdb, projectile / basic star attack)
  minBase: 0.8,           // Inputs C16 (meowdb)
  maxBase: 1.0,           // Inputs C17 (meowdb)
};

// wAtk: total weapon attack. luk: total LUK. strDex: total STR + DEX.
// crit: crit rate as a fraction (0.25 = 25%). critDmg: crit damage as a fraction (0.58 = 58%).
// Returns { min, max, avg } where avg = (min + max) / 2 * (1 + crit * critDmg), as the workbook does.
export function starDamage({ wAtk, luk, strDex, attackPower = DEFAULTS.attackPower, crit = 0, critDmg = 0, c = DEFAULTS }) {
  for (const [name, v] of Object.entries({ wAtk, luk, strDex, attackPower })) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a number >= 0, got ${v}`);
  }
  // the suite's one damage model (../damage.mjs), a star shot: LUK x 2.5 (min LUK x 0.77 x 2.5) + STR + DEX, 0.8 .. 1.0 base, AP / 50
  const h = weaponHit({ weapon: "claw", stats: { luk, str: strDex, dex: 0 }, watk: wAtk, attackPower, attack: "projectile", mult: c.starMultiplier, mastery: c.clawMastery });
  const { min, max } = h;
  const avg = ((min + max) / 2) * (1 + crit * critDmg);
  return { min, max, avg };
}

// Base DEX rule from the workbook (Notes, DEX rule): base DEX is the smallest value that still lets you wear
// the claw (50 DEX total) and the level-50 clothes (40 DEX total). Every other AP goes to LUK.
// gearDexFree: DEX from items with no DEX requirement (earring, cape, robe). gearDexReq: DEX from items that need DEX.
export function baseDex({ gearDexFree = 0, gearDexReq = 0, clawReq = 50, clothesReq = 40 }) {
  return Math.max(0, clawReq - gearDexFree - gearDexReq, clothesReq - gearDexFree);
}
