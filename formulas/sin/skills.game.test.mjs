// The per-level skill table against the game files' own level texts (data/game/skills.json). Skipped without a game extract.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SKILLS } from "./skills.mjs";

const file = new URL("../../data/game/skills.json", import.meta.url);
const skip = !existsSync(file);
const read = () => { const j = JSON.parse(readFileSync(file, "utf8")); return Array.isArray(j) ? j : Object.values(j); };

// column of SKILLS -> what the level text says
const PICK = {
  "Nimble Body": { acc: /Accuracy \+(\d+)/, avoid: /Evasion \+(\d+)/ },
  "Keen Eyes": { range: /\+(\d+)/ },
  "Lucky Seven": { pct: /Damage (\d+)%/ },
  "Claw Mastery": { ap: /Attack Power \+(\d+)/i, retrieve: /(\d+)% chance/i },
  "Critical Throw": { rate: /(\d+)%/, dmg: /Critical Damage \+?(\d+)%/i },
  "Haste": { speed: /Speed \+(\d+)/i, jump: /Jump \+(\d+)/i },
};

test("the Thief and Assassin table matches the game files", { skip }, () => {
  const all = read();
  for (const [key, s] of Object.entries(SKILLS)) {
    const g = all.find((x) => x.name === s.name && x.levelDesc && Math.floor(x.id / 1000000) === 4);
    assert.ok(g, key + " is in the game data");
    assert.equal(Object.keys(g.levelDesc).length, s.max, key + " levels");
    for (const [column, re] of Object.entries(PICK[s.name])) {
      const got = Array.from({ length: s.max }, (_, i) => Number(re.exec(g.levelDesc["h" + (i + 1)])?.[1] ?? NaN));
      assert.deepEqual(got, s[column], `${s.name} ${column}; level 1 text: ${g.levelDesc.h1}; top: ${g.levelDesc["h" + s.max]}`);
    }
  }
});
