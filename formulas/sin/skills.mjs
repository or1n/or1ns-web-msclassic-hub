// Thief (1st job) and Assassin (2nd job) skill levels -> the stats they give. Per-level values as listed on meowdb.com skill pages
// (meowdb.com/msclassic/skills/thief/... and /assassin/..., read 2026-12-11, after the COT2 update). Pure.
import { masteryFactor } from "../damage.mjs";

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
export const SKILLS = {
  nimbleBody: { name: "Nimble Body", job: 1, max: 15, slug: "thief/nimble-body", acc: seq(15, (l) => l), avoid: seq(15, (l) => l) },
  keenEyes: { name: "Keen Eyes", job: 1, max: 15, slug: "thief/keen-eyes", range: [50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 200] },
  luckySeven: { name: "Lucky Seven", job: 1, max: 20, slug: "thief/lucky-seven", pct: [50, 54, 58, 62, 66, 70, 74, 78, 82, 86, 90, 94, 98, 102, 106, 110, 114, 118, 122, 130] },
  clawMastery: { name: "Claw Mastery", job: 2, max: 20, slug: "assassin/claw-mastery", mastery: [1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10], ap: seq(20, (l) => l), retrieve: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25] },
  criticalThrow: { name: "Critical Throw", job: 2, max: 30, slug: "assassin/critical-throw", rate: [1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15], dmg: seq(30, (l) => (l === 30 ? 35 : l + 4)) },
  haste: { name: "Haste", job: 2, max: 20, slug: "assassin/haste", speed: seq(20, (l) => (l === 20 ? 30 : l + 9)), jump: [1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10] },
};
const at = (arr, lv) => (lv > 0 ? arr[Math.min(lv, arr.length) - 1] : 0);

/** levels: { nimbleBody, keenEyes, luckySeven, clawMastery, criticalThrow, haste }. Crit as fractions, the way the builder counts them. */
export function skillEffects(levels = {}) {
  const L = (k) => Math.max(0, Math.min(SKILLS[k].max, Number(levels[k]) || 0));
  const mLv = at(SKILLS.clawMastery.mastery, L("clawMastery"));
  return {
    attackPower: at(SKILLS.clawMastery.ap, L("clawMastery")),
    masteryLevel: mLv, masteryFactor: masteryFactor(mLv), retrieval: at(SKILLS.clawMastery.retrieve, L("clawMastery")) / 100,
    critRate: at(SKILLS.criticalThrow.rate, L("criticalThrow")) / 100, critDmg: at(SKILLS.criticalThrow.dmg, L("criticalThrow")) / 100,
    acc: at(SKILLS.nimbleBody.acc, L("nimbleBody")), avoid: at(SKILLS.nimbleBody.avoid, L("nimbleBody")),
    range: at(SKILLS.keenEyes.range, L("keenEyes")), luckySevenPct: at(SKILLS.luckySeven.pct, L("luckySeven")),
    hasteSpeed: at(SKILLS.haste.speed, L("haste")), hasteJump: at(SKILLS.haste.jump, L("haste")),
  };
}

/** Skill points a Thief has for each job at a character level: 1 at each job advancement (level 10 and 30) and 3 every level after,
 *  the points of a level past 30 going to the 2nd job. */
export function spTotals(level) {
  const L = Math.max(1, Math.floor(Number(level) || 1));
  // 1 SP at each job advancement level (10, 30), then 3 a level: 1st job 61 at 30, 2nd job 55 at level 48
  return { 1: L >= 10 ? 1 + 3 * (Math.min(L, 30) - 10) : 0, 2: L >= 30 ? 1 + 3 * (Math.min(L, 70) - 30) : 0 };
}
