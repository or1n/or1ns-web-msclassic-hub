import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { computeBuild, suggestUpgrades, baseDexNeeded, scrollEffect, slotsLeft, setsFor, pricePerStar } from "./build.mjs";
import { starDamage } from "./damage.mjs";

const kb = JSON.parse(await readFile(new URL("../../data/knowledge/sin.json", import.meta.url), "utf8"));
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);

// DEX rule (workbook Notes): claw 50, clothes 40, no-requirement items first.
assert.equal(baseDexNeeded({}), 50);
assert.equal(baseDexNeeded({ gearDexFree: 20 }), 30);
assert.equal(baseDexNeeded({ gearDexFree: 45 }), 5);
assert.equal(baseDexNeeded({ gearDexFree: 10, gearDexReq: 40 }), 30);   // clothes still need 40 DEX before they are worn: 40 - 10

// Nothing worn: pool 253, base DEX 50, LUK 203, STR 4. No weapon attack, so no damage.
const none = computeBuild(kb, { equips: {} });
assert.equal(none.baseDex, 50);
assert.equal(none.luk, 203);
assert.equal(none.strDex, 54);
assert.equal(none.avg, 0);

// One clean W.ATK 34 claw: the damage is the workbook formula with LUK 203 and STR+DEX 54.
const claw = computeBuild(kb, { equips: { claw: { item: "steel-slain-clean-34" } } });
const expected = starDamage({ wAtk: 34, luk: 203, strDex: 54, attackPower: 30, crit: 0.2, critDmg: 0.55 });
close(claw.avg, expected.avg, "claw only");
assert.equal(claw.cost.total, 2100000);

// Seven Lesser claw scrolls: +7 expected W.ATK for 7 × 60,000.
const scrolled = computeBuild(kb, { equips: { claw: { item: "steel-slain-clean-34", scrolls: { lesser: 7 } } } });
close(scrolled.watk, 41, "34 + 7 lesser");
assert.equal(scrolled.cost.scrolls, 420000);
assert.equal(slotsLeft(kb, "claw", { item: "steel-slain-clean-34", scrolls: { lesser: 7 } }), 0);

// Intermediate (60%, +2) is worth 1.2 expected points; Greater (10%, +4) is worth 0.4.
close(scrollEffect(kb, "claw", { item: "steel-slain-clean-34", scrolls: { intermediate: 1 } }).gain, 1.2, "intermediate");
close(scrollEffect(kb, "claw", { item: "steel-slain-clean-34", scrolls: { greater: 1 } }).gain, 0.4, "greater");

// Gear DEX frees ability points for LUK: Green China (DEX 5 + 5) and a Green Napoleon cape (DEX 3) = 13 DEX.
const dex = computeBuild(kb, { equips: { claw: { item: "steel-slain-clean-34" }, top: { item: "green-china-top" }, bottom: { item: "green-china-pants" }, cape: { item: "green-napoleon" } } });
assert.equal(dex.baseDex, 37);     // 50 - 13
assert.equal(dex.dex, 50);          // never over the claw's 50 by base alone
assert.equal(dex.luk, 253 - 37);
assert.deepEqual(dex.wear, []);

// Stars: Icicle × 3 gives W.ATK 21 for 3,000,000.
const stars = computeBuild(kb, { equips: {}, stars: { id: "icicle", sets: 3 } });
assert.equal(stars.watk, 21);
assert.equal(stars.cost.stars, 3000000);
assert.equal(stars.starsTotal, 2400);

// Advice: with a claw and 1M left, the best buys are affordable, positive and sorted by damage per million.
const adv = suggestUpgrades(kb, { equips: { claw: { item: "steel-slain-clean-34" } }, stars: { id: "wolbi", sets: 5 } }, { budgetLeft: 1000000, limit: 5 });
assert.ok(adv.suggestions.length > 0);
for (const s of adv.suggestions) { assert.ok(s.cost <= 1000000 && s.gain > 0); }
for (let i = 1; i < adv.suggestions.length; i++) assert.ok(adv.suggestions[i - 1].perMillion >= adv.suggestions[i].perMillion);

// Sets for a star target (user guess: about 2000 stars; 800 per set -> 3 sets).
assert.deepEqual(setsFor(2000, 800), { sets: 3, total: 2400, over: 400 });
assert.equal(setsFor(0, 800), null);
close(pricePerStar(kb.stars.find((s) => s.id === "icicle")), 1000000 / 800, "price per star");
assert.equal(pricePerStar(kb.stars.find((s) => s.id === "kumbi")), null);

// Every knowledge row names its source and a status.
for (const row of [...kb.items, ...kb.scrolls, ...kb.stars]) assert.ok(row.source && row.status, `source or status missing on ${row.id || row.slot + row.stat + row.tier}`);

console.log("build tests passed");

// Manual base stats and per-item overrides.
import { itemSlots } from "./build.mjs";
const man = computeBuild(kb, { character: { manual: true, baseDex: 60, baseLuk: 190, baseStr: 4, mastery: 20, warriorPot: true }, equips: { claw: { item: "steel-slain-clean-34" } } });
assert.equal(man.luk, 190); assert.equal(man.dex, 60); assert.equal(man.attackPower, 30);
const over = computeBuild(kb, { character: { manual: true, baseDex: 50, baseLuk: 200, baseStr: 4 }, equips: { claw: { item: "steel-slain-clean-34", override: { base: { watk: 40 }, slots: 5 } } } });
assert.equal(over.watk, 40);
assert.equal(itemSlots(kb.items.find((i) => i.id === "steel-slain-clean-34"), { override: { slots: 5 } }), 5);
const noCrit = computeBuild(kb, { character: { critSkill: false }, equips: {} });
assert.equal(noCrit.critRate, 0);
console.log("manual stats tests passed");

// Buy + scroll to the end ("combo") and the use-up-the-slots move: every suggestion says what it changes, and a combo costs
// the piece plus every scroll it uses (a failed scroll still costs its price).
{
  const t0 = Date.now();
  const st = { equips: { claw: { item: "steel-slain-clean-34" } }, stars: { id: "wolbi", sets: 5 } };
  const all = suggestUpgrades(kb, st, { budgetLeft: 50_000_000, limit: 5000 }).suggestions;
  const ms = Date.now() - t0;
  const combos = all.filter((s) => s.kind === "combo");
  assert.ok(combos.length > 0, "combo moves exist");
  assert.ok(ms < 5000, `suggestions stay fast: ${ms} ms`);
  for (const s of combos) {
    assert.ok(s.count >= 1 && s.scrollName && s.deltas && s.cost > 0 && s.gain > 0);
    assert.ok(Number.isFinite(s.deltas.watk) && Number.isFinite(s.deltas.critRate));
  }
  const fill = combos.find((s) => s.buys === false);
  if (fill) { const after = computeBuild(kb, fill.next), before = computeBuild(kb, st); assert.ok(after.avg > before.avg, "using up the slots adds damage"); }
  const buy = combos.find((s) => s.buys === true);
  if (buy) { const it = kb.items.find((i) => i.id === buy.item); assert.ok(buy.cost >= (it.price ?? 0) - (kb.items.find((i) => i.id === "steel-slain-clean-34").price ?? 0), "a combo costs at least the piece"); }
  assert.ok(all.every((s) => s.deltas && Math.abs(s.deltas.avg - s.gain) < 1e-9), "every suggestion carries what it changes");
}
console.log("build combos: ok");
