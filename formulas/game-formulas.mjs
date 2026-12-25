// MapleStory Classic combat and movement formulas, as published on meowdb.com/msclassic/formulas (read 2026).
// Pure functions, no I/O: every web app imports these instead of re-deriving the maths. Tests: shared/node/game-formulas.test.mjs.
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// ---- Avoidability: how often a monster hits you ----
export const avoidFromStats = (luk, dex) => Math.floor(luk / 3) + Math.floor(dex / 6) + 5;   // base Avoid before equipment, skills and buffs
/** Chance (0..1) that a monster's regular attack hits. playerEva = Avoid incl. gear/buffs; mobAcc = monster accuracy. */
export function monsterHitChance({ playerLevel, mobLevel, mobAcc, playerEva }) {
  const G = Math.max(0, playerLevel - mobLevel);
  const A = (mobAcc * 100) / (5 * (G + 51));
  const E = playerEva / (1 + playerEva / 80) / (1 + G / 40);
  const D = A - E;
  const f = 0.15 + 0.20 / (1 + Math.exp(D / 12));
  let cand;
  if (E > A * (1 + f)) cand = clamp(Math.exp((A - E) / 18) * 0.03, 0.02, 0.03);
  else cand = clamp((A * (1 + f) - E) / (2 * f * A), 0, 1);       // P(A x R >= E), R uniform on [1-f, 1+f]
  return cand + (1 - cand) * 0.08;
}

// ---- Guards (regular attacks only) ----
export const shieldGuardChance = (shieldWdef) => (shieldWdef <= 0 ? 0 : Math.max(0.05, shieldWdef / (shieldWdef + 500)));
export const clawGuardChance = (lv) => (lv <= 0 ? 0 : lv <= 6 ? 0.03 : lv <= 13 ? 0.04 : 0.05);

// ---- Damage taken ----
/** One hit. u in [0,1) is the roll; pass 0 and 1 for the minimum and maximum. resist is the elemental resist in %. */
export function damageTaken({ mobAttack, attackRatio = 100, def, playerLevel, u = 0.5, resist = 0, bless = 0 }) {
  const eff = Math.trunc((mobAttack * attackRatio) / 100);
  const raw = eff * (1.2 + 0.2 * u);
  let t = raw * (1 - def / (def + 300 + 2 * raw)) - (def / 25 + playerLevel / 10);
  t *= 1 - resist / 100;
  t = Math.trunc(clamp(t, 1, 50_000_000));
  return bless ? t - Math.trunc((t * bless) / 100) : t;
}
export const damageTakenRange = (o) => ({ min: damageTaken({ ...o, u: 0 }), max: damageTaken({ ...o, u: 1 }) });
export const mesoGuard = (damage, reductionPct, costRatePct) => ({ taken: damage * (1 - reductionPct / 100), mesoCost: (damage * reductionPct / 100) * costRatePct / 100 });
export const fallDamage = (n) => (n <= 44 ? 0 : Math.max(1, 36 - Math.floor(336 / (n - 18))));
export const knockbackAirtime = (up = 270, gravity = 2000) => ({ sameHeight: (2 * up) / gravity, toPeak: up / gravity, rise: (up * up) / (2 * gravity) });

// ---- Attack speed ----
export const BASE_ANIMATION_MS = { swing: 800, stab: 800, spearStab: 750, bow: 800, crossbow: 820, crouched: 700, rush: 400 };
/** Speed tier after boosters: Weapon Booster is weaponTier - 2, clamped 0..12. */
export const boostedTier = (weaponTier, booster = false) => clamp(booster ? weaponTier - 2 : weaponTier, 0, 12);
/** Frames: array of frame delays in ms at tier 6. Returns the player-facing animation time (a multiple of 30 ms). */
export function animationTime(frameDelays, tier) {
  const t = clamp(tier, 0, 10);
  const native = frameDelays.reduce((s, d) => s + Math.trunc((d * (10 + t)) / 16), 0);
  return { nativeMs: native, ms: 30 * Math.ceil(native / 30) };
}
/** Completed casts in 60 s and the damage that gives, for a fixed cycle (ms) and damage per cast. */
export const oneMinute = (cycleMs, perCast) => { const n = Math.floor(60000 / cycleMs); return { casts: n, damage: n * perCast }; };
/** Long-run damage per second for a mix of outcomes [{p, w, d(ms)}]. */
export const longRunDps = (branches) => branches.reduce((s, b) => s + b.p * b.w, 0) / (branches.reduce((s, b) => s + (b.p * b.d) / 1000, 0));

// ---- Movement ----
export const walkSpeed = (speed) => (125 * (Math.min(speed, 140) + 20)) / 100;
export const climbSpeed = (speed) => Math.min(speed, 140) + 20;
export const PICKUP_BOX = { left: 25, right: 25, up: 60, down: 30 };

// ---- Ranges ----
export const eyeOfAmazon = (lv) => (lv > 0 ? 45 + 5 * lv : 0);
export const keenEyes = (lv) => (lv <= 0 ? 0 : lv >= 15 ? 200 : 40 + 10 * lv);
export const attackRange = { spell: 300, bow: (lv) => 300 + eyeOfAmazon(lv), claw: (lv) => 200 + keenEyes(lv) };

// ---- Accuracy (OSMS Data Explorer, https://osmsdataexplorer.com, CC BY 4.0, by @Slash and @ohmi; not confirmed in game by us) ----
// Common = 1.2 DEX + 2 Level + 0.6 LUK (total stats). Each class divides it and adds its own flat part; magicians use INT in place of DEX.
const ACCURACY_CLASS = { Beginner: [2.5, 5], Warrior: [2.5, 10], Magician: [5.1, 20], Bowman: [4.8, 20], Thief: [4, 15] };
/** Base ACC for a class (first job name; default Thief); total adds direct Accuracy and Nimble Body. */
export const baseAccuracy = (dex, level, luk, { job = "Thief", int = 0 } = {}) => {
  const [divisor, flat] = ACCURACY_CLASS[job] ?? ACCURACY_CLASS.Thief;
  return Math.floor(((job === "Magician" ? int : dex) * 1.2 + 2 * level + 0.6 * luk) / divisor + flat);
};
export const totalAccuracy = ({ dex, level, luk, direct = 0, nimbleBody = 0 }) => baseAccuracy(dex, level, luk) + direct + nimbleBody;

// ---- Throwing stars ----
/** Chance Claw Mastery returns a thrown star: 5% at Lv1, 9% at Lv5, 25% at Lv20 (guide values). */
export const starRetrieval = (lv) => ({ 0: 0, 1: 0.05, 5: 0.09, 20: 0.25 })[lv] ?? (lv <= 0 ? 0 : lv < 5 ? 0.05 + (lv - 1) * 0.01 : 0.09 + ((lv - 5) / 15) * 0.16);
/** Stars lost an hour: 2 stars per cast, castsPerHour casts, minus those retrieved; times the NPC recharge price per star. */
export const starsLostPerHour = (castsPerHour, retrieval) => castsPerHour * 2 * (1 - retrieval);
export const starCostPerHour = (castsPerHour, retrieval, mesoPerStar) => starsLostPerHour(castsPerHour, retrieval) * mesoPerStar;

// ---- Scrolling (Complete Scrolling Guide) ----
export const SCROLL_TIERS = { lesser: { p: 1, gain: 1, hp: 10 }, intermediate: { p: 0.6, gain: 2, hp: 15 }, greater: { p: 0.1, gain: 3, hp: 20 }, chaos: { p: 0.1, gain: 4, hp: 25, destroy: 0.5 } };
export const expectedGain = (tier, hpFamily = false) => SCROLL_TIERS[tier].p * (hpFamily ? SCROLL_TIERS[tier].hp : SCROLL_TIERS[tier].gain);
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
/** P(exactly k successes in n attempts at success chance p). */
export const successes = (n, k, p) => choose(n, k) * p ** k * (1 - p) ** (n - k);
