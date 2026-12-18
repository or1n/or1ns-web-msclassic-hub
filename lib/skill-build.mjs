// One character's skills, for the Sin Builder and the Maple Watch: every skill of its job line (meowdb skill catalog),
// the skill points of each job at its level, and for buffs the seconds each level lasts (data/knowledge/skill-durations.json).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { releasedSkills } from "./released.mjs";
import { jobLine, jobName, spByJob, classOf } from "../formulas/jobs.mjs";

const read = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return d; } };
// A skill that hits monsters, a passive or a proc is not a buff you watch.
const ATTACK_RE = /\b(hurls?|fires?|strikes?|summons?|steal|monsters?|enemy|enemies)\b/i;
const PASSIVE_RE = /(chance|when (landing|using|you)|Final Attack|passive|always)/i;
const durKeyOf = (s) => String(s?.source_url || "").split("/skills/")[1] || "";
export function isBuffSkill(s, durations) {
  if (durations?.[durKeyOf(s)]) return true;
  if (/^(Dark Sight|Nimble Feet)$/i.test(s.name)) return true;
  const d = s.description || "";
  if (ATTACK_RE.test(d) || PASSIVE_RE.test(d) || PASSIVE_RE.test(s.name)) return false;
  return !!s.duration || /temporar|for (a )?(certain |set )?(duration|time)|self-only|party/i.test(d);
}

export async function skillBuild(DATA, { job, level }) {
  const cat = await read(join(DATA, "reference", "skills-catalog.json"), { skills: [] });
  cat.skills = await releasedSkills(DATA, cat.skills);   // 3rd and 4th job are parked until the game has them
  const durs = (await read(join(DATA, "knowledge", "skill-durations.json"), { skills: {} })).skills || {};
  const name = jobName(job) || null, line = name ? jobLine(name) : ["Beginner"], sp = spByJob(level, name || "Beginner");
  const seen = new Set();
  const jobs = line.map((j) => ({
    job: j, sp: sp[j],
    skills: cat.skills.filter((s) => s.job === j && !seen.has(s.name + "|" + j) && seen.add(s.name + "|" + j)).map((s) => {
      const key = durKeyOf(s), d = durs[key] || null;
      return { name: s.name, job: j, rank: s.rank, max: Number(s.max_level) || (d ? d.length : 0), icon: s.icon_url, description: s.description, prerequisite: s.prerequisite, durKey: key, durations: d, buff: isBuffSkill(s, durs), source: s.source_url };
    }),
  }));
  return { job: name, level: Number(level) || null, class: classOf(name || "Beginner"), line, jobs, source: cat.source || "meowdb.com", };
}
