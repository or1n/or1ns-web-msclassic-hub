// Every buff the game client has a duration for, tied to its skill id, name and job: the list Buff Watch and BWatcher recognise from
// the game's own pictures (formulas/buff-icons.mjs), with no recording by the player. Built from the game extract (data/game/hud.json).
// Beginner and every class's 1st and 2nd job; the 3rd job is parked until the game has it (see formulas/jobs.mjs).
import { readFile, access } from "node:fs/promises";
import { join } from "node:path";

/** job code in the game files -> name, class and job tier (0 Beginner, 1 first job, 2 second job). */
export const JOBS = {
  0: ["Beginner", "Beginner", 0],
  100: ["Warrior", "Warrior", 1], 110: ["Fighter", "Warrior", 2], 120: ["Page", "Warrior", 2], 130: ["Spearman", "Warrior", 2],
  200: ["Magician", "Magician", 1], 210: ["F/P Wizard", "Magician", 2], 220: ["I/L Wizard", "Magician", 2], 230: ["Cleric", "Magician", 2],
  300: ["Bowman", "Bowman", 1], 310: ["Hunter", "Bowman", 2], 320: ["Crossbowman", "Bowman", 2],
  400: ["Thief", "Thief", 1], 410: ["Assassin", "Thief", 2], 420: ["Bandit", "Thief", 2],
};
const pad7 = (id) => String(id).padStart(7, "0");
export const ASSETS = {
  plate: "/data/sprites/ui/BuffIcon/IconBase/0.png",
  shades: Array.from({ length: 16 }, (_, k) => `/data/sprites/ui/SkillIcon/CoolTime/${k}.png`),
};

/** @param {string} DATA the hub's data folder */
export async function buffCatalog(DATA) {
  const hud = JSON.parse(await readFile(join(DATA, "game", "hud.json"), "utf8")), skills = [], items = [];
  for (const s of hud.buffs.skills || []) {
    const j = JOBS[s.job]; const file = `sprites/skills/${pad7(s.id)}/icon.png`;
    if (!j || !s.name || !(await access(join(DATA, file)).then(() => true, () => false))) continue;   // admin and event skills, and the parked 3rd job, are not listed
    skills.push({ kind: "skill", id: s.id, name: s.name, job: s.job, jobName: j[0], class: j[1], tier: j[2], maxLevel: s.maxLevel, timeSec: s.timeSec ?? null, cooltimeSec: s.cooltimeSec ?? null,
      icon: `/data/sprites/skills/${pad7(s.id)}/icon.png`, placeX: -(s.icon?.originX ?? 0), placeY: 32 - (s.icon?.originY ?? 32) });
  }
  for (const s of hud.buffs.items || []) {
    items.push({ kind: "item", id: s.id, name: s.name, timeSec: s.timeSec ?? null, cooldownSec: s.cooldownSec ?? null, sharedCooldownWith: s.sharedCooldownWith ?? null,
      icon: `/data/sprites/hud/buff-items/${s.id}.png`, placeX: -(s.originX ?? 0), placeY: 32 - (s.originY ?? 32) });
  }
  skills.sort((a, b) => a.job - b.job || a.id - b.id); items.sort((a, b) => a.id - b.id);
  return { clientVersion: hud.clientVersion ?? null, assets: ASSETS, skills, items };
}
