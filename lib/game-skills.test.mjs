import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gameSkillCatalog } from "./game-skills.mjs";
import { skillBuild } from "./skill-build.mjs";

test("the skill list comes from the game extract with the keys pages saved", async () => {
  const DATA = mkdtempSync(join(tmpdir(), "gs-")); mkdirSync(join(DATA, "game"));
  writeFileSync(join(DATA, "game", "skills.json"), JSON.stringify([
    { id: 3100000, job: 310, name: "Bow Mastery", desc: "[Master Level: 20]\nBetter bows.", maxLevel: 20, req: {}, levels: {} },
    { id: 3100001, job: 310, name: "Amazon's Judgement", desc: "[Master Level: 5]\nJudges.\nRequired Skill: #cAt least Level 3 Bow Mastery#", maxLevel: 5, req: { 3100000: 3 }, levels: { 1: { time: 60, cooltime: 5 }, 2: { time: 60 } } },
    { id: 1111000, job: 111, name: "Third job skill" }, { id: 8001000, job: 800, name: "GM's Haste" }, { id: 1301006, job: 130, name: "" },
  ]));
  const { skills } = gameSkillCatalog(DATA);
  assert.deepEqual(skills.map((s) => s.name), ["Bow Mastery", "Amazon's Judgement"]);
  const s = skills[1];
  assert.deepEqual([s.job, s.rank, s.max_level, s.description, s.prerequisite, s.duration, s.cooldown], ["Hunter", "2nd Job", 5, "Judges.", "At least Level 3 on Bow Mastery", "60 sec", "5 SEC"]);
  assert.equal(s.icon_url, "/data/sprites/skills/3100001/icon.png");
  const b = await skillBuild(DATA, { job: "Hunter", level: 40 });
  assert.equal(b.jobs.at(-1).skills[1].durKey, "hunter/amazon-s-judgement");
});

test("no extract gives an empty list", () => { assert.deepEqual(gameSkillCatalog(join(tmpdir(), "nothing-here")).skills, []); });
