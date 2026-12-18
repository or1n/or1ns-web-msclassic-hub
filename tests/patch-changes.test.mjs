import assert from "node:assert/strict";
import { buildNameIndex, parseChanges, classify, summarize } from "../lib/patch-changes.mjs";

assert.equal(classify("Damage (Lv. 1 - 30): 270% - 360% → 280% - 370%").type, "buff");
assert.equal(classify("Damage: 400% → 350%").type, "nerf");
assert.equal(classify("Cooldown: 10 sec → 8 sec").type, "buff", "a shorter cooldown is a buff");
assert.equal(classify("MP Cost: 20 → 30").type, "nerf", "a higher cost is a nerf");
assert.equal(classify("Added a 30-second cooldown to the HP recovery effect.").type, "nerf");
assert.equal(classify("Added a new boss to Florina Beach.").type, "new");
assert.equal(classify("Resolved an issue where Stores could not be opened.").type, "fix");
assert.equal(classify("Removed the level limit.").type, "removed");
assert.equal(classify("Updated the skill description.").type, "change");

const index = buildNameIndex({ skills: [{ id: 1, name: "Axe Mastery" }, { id: 2, name: "Rush" }], npcs: [{ id: 9, name: "Mariel" }], items: [{ id: 5, name: "Hero's Gloves" }], jobs: ["Fighter"] });
const text = ["JOB SKILL CHANGES", "WARRIOR", "Fighter", "Axe Mastery", "Chance to Inflict Bleed (Lv. 1 - 20): 5% - 25% → 20% - 40%", "Rush", "Updated the skill description.", "GENERAL CHANGES AND BUG FIXES", "Resolved an issue where Hero's Gloves appeared incorrectly.", "Mariel now gives 500,000 mesos."].join("\n");
const rows = parseChanges({ id: 1, name: "Patch Notes", live_date: "2026-12-08T00:00:00Z", url: "u", text }, index);
assert.equal(rows.length, 4);
assert.deepEqual([rows[0].domain, rows[0].job, rows[0].entity_kind, rows[0].entity, rows[0].type, rows[0].property], ["skill", "Fighter", "skill", "Axe Mastery", "buff", "chance"]);
assert.equal(rows[1].entity_id, 2);
assert.deepEqual([rows[2].type, rows[2].entity_kind, rows[2].entity], ["fix", "item", "Hero's Gloves"]);
assert.equal(rows[3].entity, "Mariel");
// range changes compare both ends; cost-like words flip the direction
assert.equal(classify("Attack Power (Lv. 1 - 30): 5 - 35 → 5 - 20").type, "nerf");
assert.equal(classify("Decreased the storage fees for the following storage furnishings:").type, "buff");
assert.equal(classify("Wooden Top: 400 mesos → 800 mesos", "", "Increased the cost to recharge the following items:").type, "nerf");
assert.equal(classify("Increased the cooldown of the skill.").type, "nerf");
assert.equal(classify("Reduced the cooldown of the skill.").type, "buff");
assert.equal(classify("The skill no longer consumes arrows.").type, "buff");
assert.equal(classify("Monsters can no longer be hit from behind.").type, "nerf");
assert.equal(classify("Changed so the skill can now be used with a Dagger equipped.").type, "buff");
assert.equal(classify("A new world, Zenith, has been added!").type, "new");
assert.equal(classify("Increased the number of monsters that can drop Mokbi Throwing Stars.").property, "drop rate");
assert.equal(classify("Slightly reduced the hunting efficiency of the following maps:").type, "nerf");
assert.equal(classify("Improved the hunting efficiency of the following maps.").type, "buff");

// a contents list, a preview post, the developers' comment and list lines
const idx2 = buildNameIndex({ skills: [{ id: 1, name: "Rush" }, { id: 2, name: "Rush" }], maps: [{ id: 7, name: "Dilapidated Tomb" }], jobs: [] });
const body = ["TABLE OF CONTENTS", "Job Skill Changes", "JOB SKILL CHANGES", "[Developer Team Comment]", "We looked at hunting efficiency and increased several things.", "WARRIOR", "Page", "Rush", "Distance (Lv. 1 - 20): 130 - 150 → 140 - 160", "Distance (Lv. 1 - 20): 130 - 150 → 140 - 160", "MAP AND MOB CHANGES", "Map Changes", "Slightly reduced the hunting efficiency of the following maps:", "Dilapidated Tomb", "Back to Top"].join("\n");
const r2 = parseChanges({ id: 2, name: "Patch Notes", live_date: "2026-12-08T00:00:00Z", url: "u", text: body }, idx2);
assert.equal(r2.length, 2, "contents, comment and duplicate lines give no rows; the list replaces its heading line");
assert.deepEqual([r2[0].job, r2[0].subject, r2[0].entity_kind, r2[0].entity_id, r2[0].type], ["Page", "Rush", "skill", null, "buff"], "a skill name shared by two jobs keeps its kind but no id");
assert.deepEqual([r2[1].type, r2[1].entity_kind, r2[1].entity_id, r2[1].domain], ["nerf", "map", 7, "map_mob"]);
assert.deepEqual(parseChanges({ id: 3, name: "Winter Update Preview", live_date: "2026-12-02", text: "NEW UPDATES\nAdded a new boss." }, idx2), []);
const sm = summarize(r2);
assert.deepEqual([sm.total, sm.types.buff, sm.types.nerf, sm.domains.skill, sm.domains.map_mob], [2, 1, 1, 1, 1]);
console.log("ok");
