// Assassin (Sin) damage per star throw, as the workbook "Assassin_damage_planner.xlsx" computes it (Inputs tab).
// Source of the formula: the workbook's Inputs tab, which cites the meowdb damage guide (credit: Slash).
// meowdb asks for permission and credit before its data is used; see CREDITS.md. Constants live in DEFAULTS.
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
  const lukMin = c.clawMastery * c.starMultiplier;  // Inputs C12: min LUK coefficient 1.925
  const lukMax = c.starMultiplier;                  // Inputs C13: max LUK coefficient 2.5
  const min = wAtk * (c.minBase + (luk * lukMin + strDex) / 100 + attackPower / 50);
  const max = wAtk * (c.maxBase + (luk * lukMax + strDex) / 100 + attackPower / 50);
  const avg = ((min + max) / 2) * (1 + crit * critDmg);
  return { min, max, avg };
}

// Base DEX rule from the workbook (Notes, DEX rule): base DEX is the smallest value that still lets you wear
// the claw (50 DEX total) and the level-50 clothes (40 DEX total). Every other AP goes to LUK.
// gearDexFree: DEX from items with no DEX requirement (earring, cape, robe). gearDexReq: DEX from items that need DEX.
export function baseDex({ gearDexFree = 0, gearDexReq = 0, clawReq = 50, clothesReq = 40 }) {
  return Math.max(0, clawReq - gearDexFree - gearDexReq, clothesReq - gearDexFree);
}
