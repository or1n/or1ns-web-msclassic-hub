// MapleStory Classic damage, the whole way from your stats to the number on screen, in the order the game applies each step.
// Served at /formulas/damage.mjs; every app uses this one model.
//
// Weapon multipliers: OSMS Data Explorer (https://osmsdataexplorer.com) CC BY 4.0, by @kirbypickr, @Slash, @cptbattler and @ohmi (not confirmed in game).
// Formulas: meowdb "Dealing Damage" and "Atk Spd & Movement" (credit: MeowDB, meowdb.com/msclassic/formulas), which agree with the
// henesys.gg Damage Calculator (launch client) and with the Assassin workbook for a basic star throw.
//
//  1 Base     M = (MasteryLevel / 10 + 0.1) x 0.7  (Lucky Seven: M = 0.5)
//             MIN = S x WATK x (0.8 + (Primary x M x Mult + Secondary) / StatDiv + AP / APDiv)
//             MAX = S x WATK x (1.0 + (Primary x Mult + Secondary) / StatDiv + AP / APDiv)
//             Spell: MagicTotal = floor(INT / 2) + M.ATT; MIN = S x MagicTotal x (1 + INT x M / 125), MAX = S x MagicTotal x (1 + INT / 125)
//  2 Skill    Combo, Panic/Coma, Charge multiply the skill's power
//  3 Monster  x 100 / (DEF + 100); element 0 / 0.75 / 1 / 1.25; higher level: 1 / (1 + gap^2 x 0.005) for gaps 1-9, 1 / (1 + gap x 0.05) from 10
//  4 Hit      crit x (1 + d) (base 5% rate, 20% damage); Element Amplification, Shadow Partner, Iron Arrow 0.8^i
//  5 Final    trunc(clamp(value, 1, 99999))

/** Primary and secondary stat per weapon (a claw or dagger uses LUK, with STR + DEX as secondary). */
export const WEAPON_STATS = {
  sword: ["str", ["dex"]], axe: ["str", ["dex"]], blunt: ["str", ["dex"]], spear: ["str", ["dex"]], polearm: ["str", ["dex"]],
  bow: ["dex", ["str"]], crossbow: ["dex", ["str"]], claw: ["luk", ["str", "dex"]], dagger: ["luk", ["str", "dex"]], wand: ["str", ["dex"]], staff: ["str", ["dex"]],
};

/** Weapon multiplier per action. "mixed" is the skill-set mixed action; average() gives the basic-attack average (60% swing / 40% stab). */
export const WEAPON_MULT = {
  "1h sword": { swing: 2.0, stab: 2.0, mixed: 2.0 }, "2h sword": { swing: 2.5, stab: 2.5, mixed: 2.5 },
  "1h axe": { swing: 2.6, stab: 1.4, mixed: 2.0 }, "1h blunt": { swing: 2.6, stab: 1.4, mixed: 2.0 },
  "2h axe": { swing: 3.0, stab: 2.0, mixed: 2.5 }, "2h blunt": { swing: 3.0, stab: 2.0, mixed: 2.5 },
  spear: { swing: 1.5, stab: 3.5, mixed: 2.5 }, polearm: { swing: 3.5, stab: 1.5, mixed: 2.5 },
  dagger: { swing: 1.0, stab: 2.0, mixed: 1.5 },
  bow: { swing: 1.0, stab: 1.0, shoot: 2.5, mixed: 1.0 }, crossbow: { swing: 1.0, stab: 1.0, shoot: 2.7, mixed: 1.0 }, claw: { swing: 1.0, stab: 1.0, shoot: 2.5, mixed: 1.0 },
  wand: { swing: 2.0, stab: 2.0, mixed: 2.0 }, staff: { swing: 2.0, stab: 2.0, mixed: 2.0 },
};
export const averageMult = (w, swing = 0.6) => { const m = WEAPON_MULT[w]; return m ? swing * m.swing + (1 - swing) * m.stab : null; };

/** Attacks with their own rules (meowdb "Special Attack Rules"). */
export const ATTACKS = {
  basic: { label: "Regular attack" },
  projectile: { label: "Star / arrow shot", mult: 2.5 },
  luckySeven: { label: "Lucky Seven", mult: 3.0, mastery: 0.5, hits: 2, weapon: "claw" },
  drain: { label: "Drain", mult: 2.5 },
  closeSwing: { label: "Close-range swing (bow, crossbow, claw)", mult: 1.0, statDiv: 300, apDiv: 150 },
  closeStab: { label: "Close-range stab (bow, crossbow, claw)", mult: 1.0, statDiv: 300, apDiv: 50 },
  crouch: { label: "Crouched attack", mult: 1.0, statDiv: 300, apDiv: 150, base: [0.2, 0.3] },
};

export const masteryFactor = (level) => (Math.max(0, level) / 10 + 0.1) * 0.7;
export const BASE_CRIT = { rate: 0.05, damage: 0.2 };
export const CAP = 99999;
const fin = (v) => Math.trunc(Math.max(1, Math.min(CAP, v)));

/**
 * Step 1, weapon attacks. Returns the raw { min, max, avg } per hit before the monster.
 * stats { str, dex, int, luk } totals; watk total weapon attack (weapon + stars/arrows + gear + buffs);
 * attackPower: Attack from skills (Claw Mastery's +AP, Warrior Elixir ...); masteryLevel 0..10 (10 = mastery skill at Lv 20).
 */
export function weaponHit({ weapon, stats, watk, attackPower = 0, skillPct = 100, masteryLevel = 0, attack = "basic", action = null, mult = null, mastery = null }) {
  const a = ATTACKS[attack] || ATTACKS.basic, ws = WEAPON_STATS[String(weapon).replace(/^(1h|2h) /, "")] || WEAPON_STATS[weapon];
  if (!ws) throw new Error(`unknown weapon ${weapon}`);
  const primary = stats[ws[0]] || 0, secondary = ws[1].reduce((s, k) => s + (stats[k] || 0), 0);
  // a crossbow bolt has its own shoot multiplier
  const shot = attack === "projectile" && weapon === "crossbow" ? WEAPON_MULT.crossbow.shoot : a.mult;
  const m = mult ?? shot ?? (action ? WEAPON_MULT[weapon]?.[action] : averageMult(weapon));
  const M = mastery ?? a.mastery ?? masteryFactor(masteryLevel), sd = a.statDiv ?? 100, ad = a.apDiv ?? 50, [b0, b1] = a.base ?? [0.8, 1.0], S = skillPct / 100;
  const min = S * watk * (b0 + (primary * M * m + secondary) / sd + attackPower / ad);
  const max = S * watk * (b1 + (primary * m + secondary) / sd + attackPower / ad);
  const avg = S * watk * ((b0 + b1) / 2 + (primary * (M + 1) / 2 * m + secondary) / sd + attackPower / ad);
  return { min, max, avg, hits: a.hits ?? 1, mult: m, mastery: M };
}

/** Step 1, spells. matk = M.ATT from wand/staff, scrolls and buffs. */
export function spellHit({ int, matk, skillPct = 100, masteryLevel = 0 }) {
  const S = skillPct / 100, M = masteryFactor(masteryLevel), total = Math.floor(int / 2) + matk;
  const min = S * total * (1 + int * M / 125), max = S * total * (1 + int / 125);
  return { min, max, avg: (min + max) / 2, hits: 1, magicTotal: total };
}

/** Step 2, skill bonuses (multiply the skill's power). */
export const combo = (comboLevel) => 1 + (5 + Math.floor(comboLevel / 2)) / 100;
export const panic = (orbs) => 1 + 5 * orbs * (orbs - 1) / 100;
export const charge = (lv) => 1 + (lv <= 8 ? lv + 1 : lv === 9 ? 9 : 5 + Math.floor(lv / 2)) / 100;

/** Step 3, the monster. */
export const effectiveDef = (baseDef, flat = 0, pct = 0) => Math.max(0, flat + Math.trunc((1 + pct / 100) * baseDef));
export const defended = (raw, def) => raw * 100 / (def + 100);
export const ELEMENT = { immune: 0, resistant: 0.75, neutral: 1, weak: 1.25 };
export function levelScale(mobLevel, level) {
  const gap = mobLevel - level; if (gap <= 0) return 1;
  return gap < 10 ? 1 / (1 + gap * gap * 0.005) : 1 / (1 + gap * 0.05);
}

/** Step 4, multipliers after defence. shadowPartner(lv) is the average over a whole cast; osms.mjs shadowPartnerHits applies it hit by hit. */
export const elementAmp = (lv) => (lv >= 30 ? 1.35 : (104 + lv) / 100);
export const shadowPartner = (lv) => (lv >= 30 ? 1.4 : (109 + lv) / 100);
export const ironArrow = (i) => 0.8 ** i;
export const expectedCrit = (rate, dmg) => 1 + rate * dmg;

/**
 * Steps 3-5 on a raw hit: the numbers you see against one monster, and per cast.
 * mob { level, def, element } (def = W.DEF for weapons, M.DEF for spells); crit { rate, damage } as fractions (adds to the base 5% / 20%
 * only if you pass it so); extra = any further multiplier (Shadow Partner, Element Amplification ...).
 */
/** @param {{ min: number, max: number, avg: number, hits?: number }} raw @param {{ level?: number, mob?: { def?: number, element?: string, level?: number }, crit?: { rate?: number, damage: number }, extra?: number }} [o] */
export function againstMob(raw, { level = 1, mob = {}, crit = BASE_CRIT, extra = 1 } = {}) {
  const k = (mob.def ? 100 / (mob.def + 100) : 1) * (ELEMENT[mob.element] ?? 1) * levelScale(mob.level ?? 0, level) * extra;
  const hit = { min: fin(raw.min * k), max: fin(raw.max * k), avg: raw.avg * k };
  const critHit = { min: fin(raw.min * k * (1 + crit.damage)), max: fin(raw.max * k * (1 + crit.damage)) };
  const avg = Math.min(CAP, hit.avg * expectedCrit(crit.rate, crit.damage)), hits = raw.hits || 1;
  return { hit, crit: critHit, avg, perCast: { min: hit.min * hits, max: critHit.max * hits, avg: avg * hits }, hits, factor: k };
}

/** Casts needed to kill: on average, at worst (every hit the lowest, no crit) and at best. */
export function hitsToKill(hp, r) {
  return { average: Math.ceil(hp / r.perCast.avg), worst: Math.ceil(hp / (r.hit.min * r.hits)), best: Math.ceil(hp / r.perCast.max) };
}

// ---- attack speed (meowdb "Atk Spd & Movement") ----
export const BASE_ANIMATION_MS = { swing: 800, stab: 800, spearStab: 750, bow: 800, crossbow: 820, crouch: 700, rush: 400 };
/** Speed tier after a booster (Weapon Booster: tier - 2), clamped 0..12. */
export const boostedTier = (tier, booster = 0) => Math.max(0, Math.min(12, tier - booster));
/** Animation time at a speed tier from its base time (each frame is scaled by (10 + tier) / 16; shown rounded up to 30 ms). */
export const animationMs = (baseMs, tier) => 30 * Math.ceil(Math.trunc(baseMs * (10 + Math.min(10, tier)) / 16) / 30);
/** Damage per second and per minute from a cycle time and the average damage per cast. */
export const dps = (cycleMs, avgPerCast) => ({ casts_per_min: Math.floor(60000 / cycleMs), per_min: Math.floor(60000 / cycleMs) * avgPerCast, dps: avgPerCast / (cycleMs / 1000) });
