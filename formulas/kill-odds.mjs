// How many casts a monster takes, as chances (1 cast, 2 casts, 3 casts, 4 or more), and how often a cast's hits land at all.
// Pure maths for Sin Builder's monster picker (the damage per hit itself comes from damage.mjs `againstMob`).
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Chance (0..1) that one of your attacks (physical or magic) hits a monster.
 * Formula: OSMS Data Explorer (https://osmsdataexplorer.com) CC BY 4.0, reverse engineered by @Slash and @ohmi. Not confirmed in game by us.
 * Base = ACC x 100 / ((2 x gap + 51) x 5), gap counts only when the monster is above you; a random factor in [1 - spread, 1 + spread] is applied
 * and the hit lands when the result reaches the monster's avoid. A large enough lead over the avoid always hits.
 * @param {{ accuracy: number, level: number, mobLevel: number, mobAvoid: number }} o
 */
export function playerHitChance({ accuracy, level, mobLevel, mobAvoid }) {
  if (!(mobAvoid > 0)) return 1;
  const gap = Math.max(0, (mobLevel || 0) - (level || 0));
  const base = (Number(accuracy || 0) * 100) / ((gap * 2 + 51) * 5);
  if (!(base > 0)) return 0;
  if (base - mobAvoid >= 25 + gap * ((level || 0) / 2 + 15)) return 1;
  const spread = 0.15 + 0.2 / (1 + Math.exp((base - mobAvoid) / 12));
  return clamp((1 + spread - mobAvoid / base) / (2 * spread), 0, 1);
}

/** A small, repeatable random generator (mulberry32): the same inputs always give the same odds. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * The number of casts to kill, by simulation (20 000 casts-sequences by default, seeded so it is repeatable).
 * hit { min, max }: damage of one hit that does not crit; critMult: a crit does that times more (1 + crit damage); critRate 0..1; hits: hits per cast (Lucky Seven throws 2);
 * hitChance 0..1 per hit; hp of the monster. Returns { casts: [p1, p2, p3, p4plus] (shares of 0..1), average, never } where `never` is the share that did not die within `maxCasts`.
 * @param {{ hit: { min: number, max: number }, critMult?: number, critRate?: number, hits?: number, hitChance?: number, hp: number, trials?: number, maxCasts?: number, seed?: number }} o
 */
export function killOdds({ hit, critMult = 1, critRate = 0, hits = 1, hitChance = 1, hp, trials = 20000, maxCasts = 60, seed = 7 }) {
  if (!(hp > 0) || !(hit.max > 0) || !(hitChance > 0)) return { casts: [0, 0, 0, 0], average: Infinity, never: 1 };
  const rand = rng(seed), counts = [0, 0, 0, 0]; let sum = 0, never = 0;
  for (let t = 0; t < trials; t++) {
    let dealt = 0, n = 0;
    while (dealt < hp && n < maxCasts) {
      n++;
      for (let h = 0; h < hits; h++) {
        if (rand() >= hitChance) continue;
        let d = hit.min + rand() * (hit.max - hit.min);
        if (critRate > 0 && rand() < critRate) d *= critMult;
        dealt += Math.min(99999, d);
      }
    }
    if (dealt < hp) { never++; continue; }
    sum += n; counts[Math.min(n, 4) - 1]++;
  }
  const done = trials - never;
  return { casts: counts.map((c) => c / trials), average: done ? sum / done : Infinity, never: never / trials };
}
