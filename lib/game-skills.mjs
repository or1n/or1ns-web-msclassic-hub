// The skill list, built from the game extract (data/game/skills.json), with the field names the pages use. Only the jobs the hub
// offers are listed (formulas/jobs.mjs parks the 3rd job); admin, event and crafting skills are not class skills.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALL_JOBS } from "../formulas/jobs.mjs";
import { JOBS } from "./buff-catalog.mjs";

const RANKS = ["Beginner", "1st Job", "2nd Job"];
// The "job/skill" key that saved Maple Watch picks hold (br-events durKey): an apostrophe becomes a dash.
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function row(s, names) {
  const [job, , tier] = JOBS[s.job];
  const levels = Object.values(s.levels || {}), time = levels[0]?.time, cool = levels[0]?.cooltime;
  const need = Object.entries(s.req || {}).filter(([id]) => names.has(id)).map(([id, lv]) => `At least Level ${lv} on ${names.get(id)}`).join(", ");
  return {
    name: s.name, job, rank: RANKS[tier], max_level: s.maxLevel || null,
    cooldown: cool ? `${cool} SEC` : null,
    duration: time && levels.every((l) => l.time === time) ? `${time} sec` : null,   // only when every level lasts as long
    description: String(s.desc || "").replace(/^\[Master Level: \d+\]\s*/, "").replace(/\s*Required Skill:[^\n]*$/, "").replace(/#c|#/g, "").trim(),
    prerequisite: need || null,
    icon_url: `/data/sprites/skills/${String(s.id).padStart(7, "0")}/icon.png`,
    source_url: `/skills/${slug(job)}/${slug(s.name)}`, source: "game files",
  };
}

const cache = new Map();
/** { updated_at, source, skills }; empty when there is no game extract. @param {string} DATA */
export function gameSkillCatalog(DATA) {
  const file = join(DATA, "game", "skills.json");
  try {
    const m = statSync(file).mtimeMs, hit = cache.get(file);
    if (hit && hit.m === m) return hit.value;
    const all = JSON.parse(readFileSync(file, "utf8"));
    const names = new Map(all.map((s) => [String(s.id), s.name]));
    const skills = all.filter((s) => s.name && JOBS[s.job] && ALL_JOBS.includes(JOBS[s.job][0]))
      .sort((a, b) => ALL_JOBS.indexOf(JOBS[a.job][0]) - ALL_JOBS.indexOf(JOBS[b.job][0]) || a.id - b.id).map((s) => row(s, names));
    const value = { updated_at: new Date(m).toISOString(), source: "game files", skills };
    cache.set(file, { m, value });
    return value;
  } catch { return { updated_at: null, source: "game files", skills: [] }; }
}
