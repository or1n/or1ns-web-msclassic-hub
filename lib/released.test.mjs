import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releasedSkills, skillIdOf } from "./released.mjs";

const DATA = mkdtempSync(join(tmpdir(), "rel-"));
mkdirSync(join(DATA, "game"));
writeFileSync(join(DATA, "game", "skills.json"), JSON.stringify([{ id: 1000 }, { id: 1100000 }]));
const skill = (id, name) => ({ name, icon_url: `https://meowdb.com/msclassic/classes/icons/${id}.png` });

test("the picture address gives the skill id", () => {
  assert.equal(skillIdOf(skill(1111000, "x")), "1111000");
  assert.equal(skillIdOf({ icon_url: "/data/icons/skills/1000.png" }), "1000");
  assert.equal(skillIdOf({}), null);
});

test("skills the game extract lacks (3rd and 4th job) are hidden", async () => {
  const out = await releasedSkills(DATA, [skill(1000, "Three Snails"), skill(1100000, "Improving HP"), skill(1111000, "Panic"), { name: "No picture" }]);
  assert.deepEqual(out.map((s) => s.name), ["Three Snails", "Improving HP", "No picture"]);
});

import { ALL_JOBS, PARKED_JOBS, THIRD_JOB_RELEASED, jobName } from "../formulas/jobs.mjs";
test("3rd jobs are parked while the game lacks them", () => {
  assert.equal(THIRD_JOB_RELEASED, false);
  for (const j of ["Crusader", "White Knight", "Dragon Knight", "F/P Mage", "I/L Mage", "Priest", "Ranger", "Sniper", "Hermit", "Chief Bandit"]) {
    assert.ok(PARKED_JOBS.has(j) && !ALL_JOBS.includes(j) && jobName(j) === null, j);
  }
  assert.ok(ALL_JOBS.includes("Fighter") && ALL_JOBS.includes("Beginner"));
});
