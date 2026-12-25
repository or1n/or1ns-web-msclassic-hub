// Golden tests for POST /api/sin/state, /api/sin/skills and /api/sin/calc (ROADMAP B9): the server's answer equals what the page's own modules
// (formulas/sin/*, damage, kill-odds, game-formulas) computed before the maths moved to the hub.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { computeBuild, scrollEffect, slotsLeft, cloneState, itemById, scrollFor, SLOT_ORDER, TIERS, resaleOf } from "./formulas/sin/build.mjs";
import { skillEffects, SKILLS } from "./formulas/sin/skills.mjs";
import { weaponHit, againstMob, hitsToKill, levelScale } from "./formulas/damage.mjs";
import { playerHitChance, killOdds } from "./formulas/kill-odds.mjs";
import { totalAccuracy, avoidFromStats } from "./formulas/game-formulas.mjs";
import { damageModel } from "./formulas/sin/optimize.mjs";
import { slotWays, fillBudget, gearTotals } from "./formulas/sin/ranking.mjs";
import { makeCanWear } from "./formulas/sin/wear.mjs";
import { comparePaths, buyPartialCost, starSets, chance } from "./formulas/sin/math.mjs";
import { starDamage } from "./formulas/sin/damage.mjs";
import { sinRoutes } from "./routes-sin.mjs";
import { kbHashOf, kbCacheClear } from "./lib/sin-kb-cache.mjs";

const kb = JSON.parse(await readFile(new URL("./data/knowledge/sin.json", import.meta.url), "utf8"));
const claw = kb.items.find((i) => i.slot === "claw" && i.price != null);
const hat = kb.items.find((i) => i.slot === "hat" && i.price != null);
if (claw) claw.hubId = 9001;   // the page attaches hub ids at load time; the file has none
if (hat) hat.hubId = 9002;
const equips = { ...(claw ? { claw: { item: claw.id, scrolls: { lesser: 1 }, owned: false } } : {}), ...(hat ? { hat: { item: hat.id, scrolls: {} } } : {}) };
const skillLevels = { nimbleBody: 10, keenEyes: 0, luckySeven: 5, clawMastery: 20, criticalThrow: 30, haste: 3 };
const char = { ...kb.character, level: 60, baseInt: 4, baseStr: 4, baseDex: 60, baseLuk: 190, startPoints: 25, apPerLevel: 5, manual: true, mobLevel: 55, mobDef: 40, mobHp: 90000 };
const state = { budget: 6_000_000, equips, stars: kb.stars[0] ? { id: kb.stars[0].id, sets: 3 } : { id: null, sets: 0 }, character: { ...char, apBuff: 0, buffCritRate: 0, buffCritDmg: 0 } };
const buffs = { acc: 3, avoid: 2, speed: 5, jump: 1 };
const wire = (x) => JSON.parse(JSON.stringify(x));

/** what the page's applyBuffs did to the character before computeBuild ran */
function oldState() {
  const fx = skillEffects({ nimbleBody: 0, keenEyes: 0, luckySeven: 0, clawMastery: 20, criticalThrow: 30, haste: 0, ...skillLevels });
  return { fx, st: { ...state, character: { ...state.character, mastery: fx.attackPower, clawMasteryFactor: fx.masteryFactor, critSkill: true, critRate: fx.critRate, critDmg: fx.critDmg, apPerLevel: 5, skillFx: fx } } };
}

function post(path, body, method = "POST") {
  return new Promise((resolve) => {
    const out = {};
    const req = Object.assign(Object.create(null), { method, url: path, headers: {}, bodyPromise: Promise.resolve(JSON.stringify(body ?? {})) });
    sinRoutes.dispatch(req, {}, path, { send: (_q, _r, status, b) => { out.status = status; out.body = b; resolve(out); } }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
const base = { kbHash: kbHashOf(kb), state, char, gender: "male", pieceJob: "usable", skillLevels, buffs };

test("the knowledge base is cached by hash: a miss asks for it, an upload is kept, a wrong hash is refused", async () => {
  kbCacheClear();
  const miss = await post("/api/sin/state", { ...base });
  assert.equal(miss.status, 409); assert.deepEqual(miss.body, { need: "kb" });
  const up = await post("/api/sin/state", { ...base, kb });
  assert.equal(up.status, 200);
  const hit = await post("/api/sin/state", { ...base });
  assert.equal(hit.status, 200);
  assert.deepEqual(wire({ ...hit.body, took_ms: 0 }), wire({ ...up.body, took_ms: 0 }));
  const bad = await post("/api/sin/state", { ...base, kbHash: "0".repeat(64), kb });
  assert.equal(bad.status, 400);
  assert.equal((await post("/api/sin/state", { ...base, kbHash: "nope" })).status, 400);
});

test("build, stats, damage tiles and slot effects equal the old in-page maths", async () => {
  await post("/api/sin/state", { ...base, kb });
  const r = (await post("/api/sin/state", { ...base })).body;
  const { fx, st } = oldState();
  const b = computeBuild(kb, st);
  const { parts, ...rest } = b;
  const { parts: sp, ...srest } = r.build;
  assert.deepEqual(srest, wire(rest));
  assert.deepEqual(sp.map((p) => [p.slot, p.item.id, p.item.name, p.watk, p.luk, p.cost]), parts.map((p) => [p.slot, p.item.id, p.item.name, p.watk, p.luk, p.cost]));
  assert.deepEqual(r.skillFx, wire(fx));
  const g = b.gear;
  assert.equal(r.stats.acc, totalAccuracy({ dex: b.dex, level: char.level, luk: b.luk, direct: (g.acc || 0) + buffs.acc, nimbleBody: fx.acc }));
  assert.equal(r.stats.avoid, avoidFromStats(b.luk, b.dex) + fx.avoid + buffs.avoid);
  assert.equal(r.stats.speed, fx.hasteSpeed + buffs.speed);
  assert.equal(r.stats.int, char.baseInt + g.int);
  const raw = weaponHit({ weapon: "claw", stats: { luk: b.luk, str: b.str, dex: b.dex }, watk: b.watk, attackPower: b.attackPower, skillPct: fx.luckySevenPct || 130, attack: "luckySeven" });
  const m = againstMob(raw, { level: char.level, mob: { level: char.mobLevel, def: char.mobDef }, crit: { rate: b.critRate || 0, damage: b.critDmg || 0 } });
  assert.equal(r.tiles.hitMin, m.hit.min); assert.equal(r.tiles.critMax, m.crit.max); assert.equal(r.tiles.perCastAvg, m.perCast.avg);
  assert.deepEqual(r.tiles.kill, wire(hitsToKill(char.mobHp, m)));
  assert.equal(r.tiles.defMult, 100 / (char.mobDef + 100));
  assert.equal(r.tiles.levelLessPct, char.mobLevel > char.level ? Math.round((1 - levelScale(char.mobLevel, char.level)) * 100) : null);
  for (const [slot, e] of Object.entries(equips)) { assert.deepEqual(r.slots[slot].fx, wire(scrollEffect(kb, slot, e))); assert.equal(r.slots[slot].left, slotsLeft(kb, slot, e)); }
  assert.equal(r.build.autoBaseDex, computeBuild(kb, { ...st, character: { ...st.character, manual: false } }).autoBaseDex);
});

test("kill odds per monster equal the old picker maths", async () => {
  await post("/api/sin/state", { ...base, kb });
  const mobs = [{ id: 1, level: 50, defense: 30, avoid: 20, hp: 5000 }, { id: 2, level: 70, defense: 120, avoid: 0, hp: 40000 }];
  const r = (await post("/api/sin/state", { ...base, want: { mobs } })).body;
  const { st } = oldState(), { fx } = oldState();
  const b = computeBuild(kb, st), acc = totalAccuracy({ dex: b.dex, level: char.level, luk: b.luk, direct: buffs.acc, nimbleBody: fx.acc });
  const raw = weaponHit({ weapon: "claw", stats: { luk: b.luk, str: b.str, dex: b.dex }, watk: b.watk, attackPower: b.attackPower, skillPct: fx.luckySevenPct || 130, attack: "luckySeven" });
  mobs.forEach((mob, i) => {
    const rr = againstMob(raw, { level: char.level, mob: { level: mob.level, def: mob.defense }, crit: { rate: b.critRate || 0, damage: b.critDmg || 0 } });
    const hc = playerHitChance({ accuracy: acc, level: char.level, mobLevel: mob.level, mobAvoid: mob.avoid || 0 });
    const o = killOdds({ hit: { min: rr.hit.min, max: rr.hit.max }, critMult: rr.hit.max ? rr.crit.max / rr.hit.max : 1, critRate: b.critRate || 0, hits: rr.hits || 1, hitChance: hc, hp: mob.hp });
    assert.equal(r.mobs[i].hc, hc); assert.equal(r.mobs[i].hitMin, rr.hit.min); assert.equal(r.mobs[i].critMax, rr.crit.max);
    assert.deepEqual(r.mobs[i].casts, wire(o.casts)); assert.equal(r.mobs[i].avg, Number.isFinite(o.average) ? o.average : null);
  });
});

test("swap deltas equal the old bargain-finder maths", async () => {
  await post("/api/sin/state", { ...base, kb });
  const cands = kb.items.filter((i) => i.slot === "claw").slice(0, 4);
  const deltas = cands.map((it) => ({ slot: "claw", item: it.id, over: { watk: 7, critRate: 0.01 } }));
  const r = (await post("/api/sin/state", { ...base, want: { deltas: [...deltas, { slot: "claw", item: "nope", over: {} }] } })).body;
  const { st } = oldState(), cur = computeBuild(kb, st).avg;
  cands.forEach((it, i) => { const next = JSON.parse(JSON.stringify(st)); next.equips.claw = { item: it.id, scrolls: {}, override: { base: { ...(it.base || {}), watk: 7, critRate: 0.01 } } }; assert.equal(r.deltas[i], computeBuild(kb, next).avg - cur); });
  assert.equal(r.deltas.at(-1), null);
});

// the page's pointValues before B9 (planner-view.mjs), kept here as the golden reference
function oldPointValues(S) {
  const base0 = computeBuild(kb, S), c = { ...kb.character, ...(S.character || {}) }, n0 = (v) => (Number.isFinite(v) ? v : 0);
  const itemOf = (e) => kb.items.find((i) => i.id === e?.item);
  const withChar = (patch) => computeBuild(kb, { ...S, character: { ...(S.character || {}), ...patch } }).avg - base0.avg;
  const cl = S.equips?.claw;
  const clawWatk = cl ? computeBuild(kb, { ...S, equips: { ...S.equips, claw: { ...cl, override: { ...(cl.override || {}), base: { ...(itemOf(cl)?.base || {}), ...(cl.override?.base || {}), watk: ((cl.override?.base?.watk ?? itemOf(cl)?.base?.watk) || 0) + 1 } } } } }).avg - base0.avg : null;
  return [withChar({ manual: true, baseLuk: base0.baseLuk + 1, baseDex: base0.baseDex }), withChar({ manual: true, baseLuk: base0.baseLuk, baseDex: base0.baseDex + 1 }), clawWatk, withChar({ critRate: n0(c.critRate ?? c.base_crit_rate) + 0.01 }), withChar({ critDmg: n0(c.critDmg ?? c.base_crit_dmg) + 0.01 })];
}
test("the value of one more point equals the old planner numbers", async () => {
  await post("/api/sin/state", { ...base, kb });
  const r = (await post("/api/sin/state", { ...base, want: { points: true } })).body;
  const { st } = oldState();
  assert.deepEqual(r.points.map((p) => p.gain), wire(oldPointValues(st)));
  assert.deepEqual(r.points.map((p) => p.stat), ["luk", "dex", "watk", "critRate", "critDmg"]);
});

test("every way to add damage and the budget plan equal the old ways.mjs composition", async () => {
  await post("/api/sin/state", { ...base, kb });
  const pick = (await post("/api/sin/state", { ...base, want: { waysPick: true } })).body.waysPick;
  assert.ok(pick.claw?.length || !claw);
  const hubId = pick.claw?.[0];
  const books = hubId ? { [hubId]: { watk: { slots: 7, variants: [{ label: "avg", g: 3, price: 2e6, s: 7 }], scrolled: [{ label: "avg", g: 3, price: 1.5e6, s: 3 }] } } } : {};
  const budgetLeft = 3e6;
  const r = (await post("/api/sin/state", { ...base, want: { ways: { budgetLeft, books } } })).body.ways;
  // old composition
  const { st } = oldState(), canWear = makeCanWear(kb, { char, pieceJob: "usable", gender: "male" }, st);
  const b = computeBuild(kb, st), model = damageModel(kb, st), totals = gearTotals(b), all = [];
  const hid = (i) => i.hubId || i.live?.hubId || null, num = (v) => (Number.isFinite(v) ? v : 0);
  for (const slot of SLOT_ORDER) {
    const e = st.equips?.[slot], worn = itemById(kb, e?.item), part = b.parts.find((p) => p.slot === slot);
    const scrollsByStat = Object.fromEntries((kb.scroll_stats[slot] || []).map((s) => [s, TIERS.map((t) => { const sc = scrollFor(kb, slot, s, t); return sc && { ...sc, label: t[0].toUpperCase() + t.slice(1) + " " + Math.round(sc.success * 100) + "% " + s, destroyOnFail: sc.destroyOnFail ?? ({ chaos: 0.5 })[t] ?? 0 }; }).filter(Boolean)]));
    const cands = kb.items.filter((i) => i.slot === slot && hid(i) && !i.variantOf && canWear(i, slot)).sort((x, y) => (y.level ?? 0) - (x.level ?? 0));
    const seen = new Set(), pk = [];
    for (const i of [worn, ...cands]) { const h = i && hid(i); if (h && !seen.has(h)) { seen.add(h); pk.push(i); } }
    assert.deepEqual(pick[slot], pk.map(hid));
    const candidates = pk.map((i) => ({ name: i.name, hubId: hid(i), base: i.base || {}, req: i.req || {}, books: books[hid(i)] || {} }));
    const wi = worn ? { name: worn.name, stats: { watk: part?.watk, luk: part?.luk, dex: part?.dex, str: part?.str, critRate: part?.critRate, critDmg: part?.critDmg }, slotsLeft: slotsLeft(kb, slot, e), resale: e?.owned ? resaleOf(worn.price) : num(worn.price) } : null;
    all.push(...slotWays({ model, totals, slot, worn: wi, scrollsByStat, candidates }));
  }
  const ways = all.filter((w) => w.damage > 0.5 && (!w.piece || canWear({ name: w.what, base: w.piece, req: w.req || {} }, w.slot)));
  assert.equal(r.rows.length, ways.length);
  assert.deepEqual(r.rows.map((w) => [w.slot, w.kind, w.what, w.damage, w.cost]), wire(ways.map((w) => [w.slot, w.kind, w.what, w.damage, w.cost])));
  const plan = fillBudget(ways, budgetLeft, () => true);
  assert.ok(r.plan.count >= 0);
  if (r.plan.dependsOn.every((x) => x == null)) assert.equal(r.plan.count, plan.pick.length);
  assert.equal(r.plan.order.length, r.plan.count);
  assert.ok(r.rows.every((w) => !("piece" in w) && Number.isFinite(w.perM) || w.perM == null));
});

test("skills table: names, maximum levels and the text of every level", async () => {
  const r = await post("/api/sin/skills", {}, "GET");
  assert.equal(r.status, 200);
  for (const [id, k] of Object.entries(SKILLS)) { assert.equal(r.body.skills[id].name, k.name); assert.equal(r.body.skills[id].max, k.max); assert.equal(r.body.skills[id].text.length, k.max + 1); }
  assert.equal(r.body.skills.nimbleBody.text[5], `ACC +${skillEffects({ nimbleBody: 5 }).acc}, avoid +${skillEffects({ nimbleBody: 5 }).avoid}`);
});

test("calculators equal the old planner page maths", async () => {
  const s = { clean: 1e6, s10: 3e4, s60: 8e4, s100: 5e5, resale: 2e5, slots: 5 };
  const old = comparePaths({ clean: s.clean, scroll10: { price: s.s10 }, scroll60: { price: s.s60 }, scroll100: { price: s.s100 }, resale: s.resale, slotsLeft: 5 });
  const r = (await post("/api/sin/calc", { scrolls: s, buy: { listing: 2e6, open: 3, odds: 60, scrollPrice: 5e5, resale: 0 }, stars: { target: 100, size: 40 }, checks: [{ wAtk: 100, luk: 300, strDex: 150, crit: 0.2, critDmg: 0.5 }], damage: { wAtk: 100, luk: 300, strDex: 150, attackPower: 30, crit: 0.2, critDmg: 0.5 }, freshnessOf: "2026-01-01T00:00:00Z" })).body;
  assert.deepEqual(r.paths, Object.values(old).map((p) => ({ label: p.label, cost: p.cost })));
  assert.equal(r.buy.total, buyPartialCost({ listing: 2e6, slotsLeft: 3, scrollPrice: 5e5, p: chance(60), resale: 0 }));
  assert.deepEqual(r.stars, starSets(100, 40));
  assert.equal(r.checks[0], starDamage({ wAtk: 100, luk: 300, strDex: 150, attackPower: 30, crit: 0.2, critDmg: 0.5 }).avg);
  assert.deepEqual(r.damage, wire(starDamage({ wAtk: 100, luk: 300, strDex: 150, attackPower: 30, crit: 0.2, critDmg: 0.5 })));
  assert.equal(r.freshness.level, "stale");
  assert.ok((await post("/api/sin/calc", { buy: { listing: 1, open: 1, odds: 0 } })).body.buy.error);
  const mk = JSON.stringify({ format: "msclassic-market-v1", items: [{ item_id: 5, item_name: "X", listings: [{ price: 9 }, { price: 4 }] }] });
  const m = (await post("/api/sin/calc", { market: mk })).body.market;
  assert.equal(m[0].lowest, 4); assert.equal(m[0].url, "https://cozy.markets/items/5#listings");
  assert.ok((await post("/api/sin/calc", { market: "{}" })).body.market.error);
});

test("the state call stays fast enough for a slider", async () => {
  await post("/api/sin/state", { ...base, kb });
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) await post("/api/sin/state", { ...base, state: { ...state, character: { ...state.character, baseLuk: 190 + i } } });
  const per = (performance.now() - t0) / 20;
  console.log(`state call: ${per.toFixed(1)} ms each (handler only, no network)`);
  assert.ok(per < 100, `a state call took ${per} ms`);
});

test("heavy state wants (mobs, deltas, ways) do not stall the main thread", async () => {
  await post("/api/sin/state", { ...base, kb });
  const mobs = Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, level: 60, defense: 40, avoid: 10, hp: 80_000 + i }));
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  const r = await post("/api/sin/state", { ...base, want: { mobs } });
  clearInterval(timer);
  assert.equal(r.status, 200);
  assert.equal(r.body.mobs.length, mobs.length);
  assert.ok(ticks >= 3, `the main thread was blocked (${ticks} timer ticks during the request)`);
});
