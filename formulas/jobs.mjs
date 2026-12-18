// Jobs, job lines and skill points. Pure: used by the hub's /api/skill-build, the Sin Builder and the Maple Watch.
import { spTotals } from "./sin/skills.mjs";

/** Each job and the job before it. An Assassin also has the Thief and Beginner skills. */
export const JOB_PARENT = {
  Warrior: "Beginner", Fighter: "Warrior", Crusader: "Fighter", Page: "Warrior", "White Knight": "Page", Spearman: "Warrior", "Dragon Knight": "Spearman",
  Magician: "Beginner", "F/P Wizard": "Magician", "F/P Mage": "F/P Wizard", "I/L Wizard": "Magician", "I/L Mage": "I/L Wizard", Cleric: "Magician", Priest: "Cleric",
  Bowman: "Beginner", Hunter: "Bowman", Ranger: "Hunter", Crossbowman: "Bowman", Sniper: "Crossbowman",
  Thief: "Beginner", Assassin: "Thief", Hermit: "Assassin", Bandit: "Thief", "Chief Bandit": "Bandit",
};
const ALIAS = { rogue: "Thief", sin: "Assassin", "fire/poison wizard": "F/P Wizard", "ice/lightning wizard": "I/L Wizard", "fire/poison mage": "F/P Mage", "ice/lightning mage": "I/L Mage", crossbow: "Crossbowman", archer: "Bowman", mage: "Magician" };
/** The Classic client has no 3rd job yet. While this is false, every 3rd job (Crusader, White Knight, Ranger ...) is parked:
 *  kept in JOB_PARENT above, but left out of ALL_JOBS, so no picker, line or build offers it. Set it to true when the game has them. */
export const THIRD_JOB_RELEASED = false;
const depth = (j) => { let n = 0; for (let p = JOB_PARENT[j]; p; p = JOB_PARENT[p]) n++; return n; };   // Warrior 1 (parent Beginner), Fighter 2, Crusader 3
export const PARKED_JOBS = new Set(Object.keys(JOB_PARENT).filter((j) => depth(j) >= 3 && !THIRD_JOB_RELEASED));
export const ALL_JOBS = ["Beginner", ...Object.keys(JOB_PARENT).filter((j) => !PARKED_JOBS.has(j))];

/** The job name as the catalog spells it, or null. */
export function jobName(job) {
  const j = String(job || "").trim().toLowerCase(); if (!j) return null;
  return ALL_JOBS.find((x) => x.toLowerCase() === j) || ALIAS[j] || null;
}
/** Beginner first, the job itself last: ["Beginner", "Thief", "Assassin"]. */
export function jobLine(job) {
  const out = []; for (let j = jobName(job); j; j = JOB_PARENT[j]) out.unshift(j);
  if (out.length && out[0] !== "Beginner") out.unshift("Beginner");
  return out;
}
/** 0 Beginner, 1 first job, 2 second job, 3 third job. */
export const tierOf = (job) => Math.max(0, jobLine(job).length - 1);
/** The class a job belongs to (Warrior, Magician, Bowman, Thief), or Beginner. */
export const classOf = (job) => jobLine(job)[1] || "Beginner";

/** Skill points for each job in the line at a character level. 1st and 2nd job: spTotals (1 at the advancement level, then 3 a level; beginner 9).
 *  3rd job follows the same rule from level 70. Beginner points are not known to the hub: null, so only the skills' max levels cap them. */
export function spByJob(level, job) {
  const L = Math.max(1, Math.floor(Number(level) || 1)), t = spTotals(L), out = {};
  jobLine(job).forEach((j, tier) => { out[j] = tier === 0 ? Math.min(9, L - 1) : tier === 1 ? t[1] : tier === 2 ? t[2] : L >= 70 ? 1 + 3 * (L - 70) : 0; });
  return out;
}

/** Levels a build can keep: each job's points at most its SP, each skill at most its max level. Drops the last skills first when over. */
export function clampLevels(levels, skillsByJob, sp) {
  const out = {};
  for (const [job, list] of Object.entries(skillsByJob)) {
    let room = sp[job] == null ? Infinity : sp[job];
    for (const s of list) { const v = Math.max(0, Math.min(s.max || 0, Math.floor(Number(levels?.[s.name]) || 0), room)); if (v) out[s.name] = v; room -= v; }
  }
  return out;
}
