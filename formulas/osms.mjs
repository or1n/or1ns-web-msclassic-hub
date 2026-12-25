// Formulas from OSMS Data Explorer (https://osmsdataexplorer.com) CC BY 4.0, reverse engineered by @Slash and @ohmi.
// Our own code of the published maths; per formula contributors are in osms-formulas.json. None is confirmed in game by us.
// Pure functions; what the hub already computed correctly (damage.mjs, game-formulas.mjs, game-tables.mjs) is reused, not repeated.
import { weaponHit, spellHit, levelScale, effectiveDef, defended, charge, ironArrow, masteryFactor } from "./damage.mjs";
import { avoidFromStats, baseAccuracy, monsterHitChance, shieldGuardChance, clawGuardChance, damageTaken, eyeOfAmazon } from "./game-formulas.mjs";
import { playerHitChance } from "./kill-odds.mjs";
import { expToNext, craftExp, craftCharLevel, partyExp, mobCapacity, CITIZEN } from "./game-tables.mjs";

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const half = (x) => Math.floor(x + 0.5);

// ---- hit detection ----
export const RANGED = { near: 65, referenceY: -28, baseHalfHeight: 20, heightDivisor: 4, maxTargets: 15, weaponRange: 300, spellRange: 350 };
/** Half height of a projectile cone at x pixels in front of the player. */
export const coneHalfHeight = (x) => RANGED.baseHalfHeight + Math.trunc(x / RANGED.heightDivisor);
export const rangedReach = (eyeLevel = 0) => RANGED.weaponRange + eyeOfAmazon(eyeLevel);
/** Slash Blast widens its box only when the first swing found exactly one monster. */
export const slashBlastReach = (level) => (level <= 10 ? 130 : 150);
/** Boxes { left, right, top, bottom } hit when they overlap; touching edges do not count. */
export const boxesOverlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// ---- damage ----
export function mesoExplosion({ masteryPct, mesos }) {
  const max = masteryPct * 5 * (1 + mesos / (mesos + 10));
  return { min: max / 2, max };
}
/** Heal against undead. roll in [0.1, 1.2]; targets = players and undead sharing the six slots. */
export function healDamage({ int, luk, magicAttack, recoveryPct, targets, roll }) {
  const base = ((int * roll + luk) / 1000 + 2.5) * (Math.floor(int / 2) + magicAttack) * (recoveryPct / 100) * ((targets - 1) * 0.5 + 1);
  return Math.trunc(base) / targets / 1.5;
}
/** Damage over time: ignores defence; one tick a second (the even split per tick is an estimate). */
export function dotDamage({ dotPct, int, magicAttack, seconds }) {
  const total = (dotPct / 100) * (Math.floor(int / 2) + magicAttack) * (int / 125 + 1);
  return { total, perTick: total / seconds };
}
export function bleedDamage({ bleedPct, primary, secondary, attackPower = 0, watk, seconds }) {
  const total = (bleedPct / 100) * ((2 * primary + secondary) / 100 + 1 + attackPower / 50) * watk;
  return { total, perTick: total / seconds };
}
/** Combo bonus in percent. Panic and Coma use the orb count; other skills use Combo Attack's own figure. */
export const comboBonusPct = ({ orbs, comboPct = 0, panicOrComa = false }) => (panicOrComa ? 5 * orbs * (orbs - 1) : orbs > 0 ? comboPct : 0);
const RESISTANCE = { immune: 0, resistant: 1, neutral: 2, weak: 3 };
const SINGLE = { immune: 0, resistant: 0.75, neutral: 1, weak: 1.25 };
/** One element: 0 / 0.75 / 1 / 1.25. Two (Element Composition): 0.25 x (r1 + r2), r = 0..3. */
export function elementMultiplier(resistances) {
  if (resistances.length === 2) return 0.25 * resistances.reduce((s, r) => s + (RESISTANCE[r] ?? 2), 0);
  return SINGLE[resistances[0]] ?? 1;
}
export const critHit = (damage, critDamagePct) => (damage * (100 + critDamagePct)) / 100;
/** Shadow Partner multiplies only the second half of the hit list. */
export const shadowPartnerHits = (hits, partnerPct) => hits.map((d, i) => (i >= Math.floor(hits.length / 2) ? (d * partnerPct) / 100 : d));
export const physicalImmune = (damage, immune, immuneDamage = 1) => (immune ? immuneDamage : damage);
export const finalDamage = (damage) => clamp(Math.trunc(damage), 1, 99999);

// ---- stat equivalency ----
export const EQUIVALENCY_WEAPONS = {
  "1h-sword": { mult: 2.0 }, "2h-sword": { mult: 2.5 }, "1h-axe-blunt": { mult: 2.12 }, "2h-axe-blunt": { mult: 2.6 },
  "spear-avg": { mult: 2.3 }, "spear-stab": { mult: 3.5 }, "polearm-avg": { mult: 2.7 }, "polearm-swing": { mult: 3.5 },
  bow: { mult: 2.5 }, crossbow: { mult: 2.7 }, claw: { mult: 2.5 }, "claw-l7": { mult: 3.0, mastery: 0.5 },
  "dagger-avg": { mult: 1.4 }, "dagger-stab": { mult: 2.0 }, barehanded: { mult: 1.0 },
};
/** Average damage without the factors that cancel out (skill %, defence, element, combo). hitChance 0..1 is optional. */
export function expectedDamage(mode, s, { hitChance = 1 } = {}) {
  const profile = EQUIVALENCY_WEAPONS[s.weapon] ?? {};
  const mastery = profile.mastery ?? masteryFactor(clamp(s.masteryLevel ?? 0, 0, 10));
  const crit = 1 + (clamp(s.critRate ?? 0, 0, 100) / 100) * (Math.max(0, s.critDamage ?? 0) / 100);
  const base = mode === "magic"
    ? (s.int / 2 + s.magicAttack) * (1 + (s.int * (1 + mastery)) / 250)
    : (0.9 + (((s.primary * (1 + mastery)) / 2) * profile.mult + s.secondary) / 100 + (s.attackPower ?? 0) / 50) * s.watk;
  return base * crit * hitChance;
}
/** How much of stat `to` gives the same damage gain as `delta` of stat `from` (bisection), or null when it cannot. */
export function equivalentAmount(mode, stats, { from, delta, to }) {
  const base = expectedDamage(mode, stats);
  const goal = expectedDamage(mode, { ...stats, [from]: (stats[from] ?? 0) + delta });
  if (!(base > 0) || goal <= base) return goal === base ? 0 : null;
  const at = (x) => expectedDamage(mode, { ...stats, [to]: (stats[to] ?? 0) + x });
  let low = 0, high = 1;
  while (at(high) < goal && high < 1e7) high *= 2;
  if (at(high) < goal) return null;
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (at(mid) < goal) low = mid; else high = mid; }
  return (low + high) / 2;
}

// ---- monster EXP and mesos ----
/** Exact up to level 31; above that an approximation of the client's curve. */
export const mobBaseExp = (level) => (level <= 31 ? Math.ceil((184 * level) / 100) : half(7.74 * 1.0536 ** level + 0.5 * level + 3));
export const mobExp = (level, kind = "regular") => (kind === "boss" ? 4 * mobBaseExp(level) : kind === "special" ? Math.floor(1.75 * mobBaseExp(level)) : mobBaseExp(level));
export const MESO_DROP_CHANCE = 0.67;
export function mesoDrop(level, roll = 100) {
  const base = Math.floor((21 * level) / 10) + 3;
  return { base, amount: Math.floor((base * roll) / 100), min: Math.floor((base * 90) / 100), max: Math.floor((base * 110) / 100) };
}
export function mesoSplit(amount, members) {
  const other = Math.floor((4 * amount) / (5 * members));
  return { other, looter: amount - (members - 1) * other };
}

// ---- one entry point per formula in osms-formulas.json ----
export const CALC = {
  "accuracy.base": (i) => baseAccuracy(i.dex, i.level, i.luk, i),
  "accuracy.avoid": (i) => avoidFromStats(i.luk, i.dex),
  "accuracy.hit-chance": (i) => playerHitChance(i),
  "range.cone-half-height": (i) => coneHalfHeight(i.x),
  "range.ranged-reach": (i) => rangedReach(i.eyeLevel),
  "range.slash-blast": (i) => slashBlastReach(i.level),
  "range.overlap": (i) => boxesOverlap(i.a, i.b),
  "damage.mastery": (i) => masteryFactor(i.masteryLevel),
  "damage.physical": (i) => { const { min, max } = weaponHit(i); return { min, max }; },
  "damage.magic": (i) => { const { min, max } = spellHit(i); return { min, max }; },
  "damage.meso-explosion": mesoExplosion,
  "damage.heal": healDamage,
  "damage.dot": dotDamage,
  "damage.bleed": bleedDamage,
  "modifier.combo": comboBonusPct,
  "modifier.charge": (i) => i.skillMult * charge(i.chargeLevel),
  "modifier.defense": (i) => defended(i.damage, effectiveDef(i.defense, i.flat, i.percent)),
  "modifier.element": (i) => elementMultiplier(i.resistances),
  "modifier.level-gap": (i) => levelScale(i.mobLevel, i.level),
  "modifier.critical": (i) => critHit(i.damage, i.critDamagePct),
  "modifier.iron-arrow": (i) => ironArrow(i.hit),
  "modifier.shadow-partner": (i) => shadowPartnerHits(i.hits, i.partnerPct),
  "modifier.immunity": (i) => physicalImmune(i.damage, i.immune),
  "modifier.clamp": (i) => finalDamage(i.damage),
  "taken.monster-hit": monsterHitChance,
  "taken.shield-guard": (i) => shieldGuardChance(i.shieldDefense),
  "taken.claw-guard": (i) => clawGuardChance(i.level),
  "taken.damage": damageTaken,
  "equivalency.expected": (i) => expectedDamage(i.mode, i.stats),
  "equivalency.amount": (i) => equivalentAmount(i.mode, i.stats, i),
  "table.exp-to-next": (i) => expToNext(i.level),
  "table.craft-exp": (i) => ({ exp: craftExp(i.craftLevel), characterLevel: craftCharLevel(i.craftLevel) }),
  "table.citizenship": (i) => ({ title: CITIZEN[i.grade][0], level: CITIZEN[i.grade][1], contribution: CITIZEN[i.grade][2] }),
  "spawn.capacity": (i) => mobCapacity(i),
  "exp.monster": (i) => mobExp(i.level, i.kind),
  "exp.party": partyExp,
  "meso.drop": (i) => mesoDrop(i.level, i.roll),
  "meso.split": (i) => mesoSplit(i.amount, i.members),
};
