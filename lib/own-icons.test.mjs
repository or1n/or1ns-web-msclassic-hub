import { test } from "node:test";
import assert from "node:assert/strict";
import { ownIcons, ownIconFor, setIconSets, itemIcon, skillIcon, iconsByName } from "./own-icons.mjs";

setIconSets([1002000, 2000000], ["0001000", "4101001"]);

test("item pictures move to the game extract when it has them", () => {
  assert.equal(itemIcon(1002000), "/data/icons/game/1002000.png");
  assert.equal(ownIconFor("/data/icons/meowdb/1002000.png"), "/data/icons/game/1002000.png");
  assert.equal(ownIconFor("https://cdn.meowdb.com/icons/2000000.png?v=2"), "/data/icons/game/2000000.png");
});

test("an item the extract lacks has no picture, not another site's", () => {
  assert.equal(ownIconFor("/data/icons/meowdb/9999999.png"), null);
  assert.equal(ownIconFor("https://cdn.meowdb.com/icons/9999999.png"), null);
});

test("a cozy picture follows the item's game id", () => {
  assert.equal(ownIconFor("/data/icons/cozy/85.png", 2000000), "/data/icons/game/2000000.png");
  assert.equal(ownIconFor("/data/icons/cozy/85.png", 5), null);
});

test("skill pictures come from the skill sprites, never from meowdb", () => {
  assert.equal(skillIcon(1000), "/data/sprites/skills/0001000/icon.png");
  assert.equal(ownIconFor("https://meowdb.com/msclassic/classes/icons/1000.png"), "/data/sprites/skills/0001000/icon.png");
  assert.equal(ownIconFor("https://meowdb.com/msclassic/classes/icons/1111000.png"), null);
});

test("ownIcons rewrites icon keys deep inside an answer and leaves the rest and unchanged objects alone", () => {
  const untouched = { name: "x", source_url: "https://meowdb.com/msclassic/skills/a" };
  const body = { rows: [{ game_id: 1002000, icon_url: "/data/icons/meowdb/1002000.png", name: "Hat" }, untouched], skill: { icon_url: "https://meowdb.com/msclassic/classes/icons/4101001.png" } };
  const out = ownIcons(body);
  assert.equal(out.rows[0].icon_url, "/data/icons/game/1002000.png");
  assert.equal(out.skill.icon_url, "/data/sprites/skills/4101001/icon.png");
  assert.equal(out.rows[1], untouched);
  assert.equal(body.rows[0].icon_url, "/data/icons/meowdb/1002000.png");
  const same = { a: 1 }; assert.equal(ownIcons(same), same);
});

test("T34: an item with an empty icon_url gets the game picture when its game id has one", () => {
  setIconSets(["1002001"], []);
  const out = ownIcons({ items: [{ id: 5, game_id: 1002001, icon_url: null }, { id: 6, game_id: 999, icon_url: null }, { id: 7, game_id: 1002001, icon_url: "" }] });
  assert.equal(out.items[0].icon_url, "/data/icons/game/1002001.png");
  assert.equal(out.items[1].icon_url, null);
  assert.equal(out.items[2].icon_url, "/data/icons/game/1002001.png");
});

test("an item without a saved picture is listed with the game extract's picture for its game id", () => {
  setIconSets([1082028], []);
  assert.deepEqual(iconsByName([{ name: "Bronze Missel", icon_url: null, game_id: 1082028 }, { name: "No picture", icon_url: null, game_id: 1 }]), { "Bronze Missel": "/data/icons/game/1082028.png" });
});
