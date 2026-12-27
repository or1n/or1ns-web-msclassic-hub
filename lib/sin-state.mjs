// The Sin Builder's maths on the hub (ROADMAP B9): one call takes the build state and answers with the finished, declared numbers the page draws
// (stats, damage tiles, kill odds, scroll effects per slot, the value of one more point of each stat, every way to add damage).
// The numbers come from the modules the page used to import (formulas/sin/*, damage, kill-odds, game-formulas); this file only strings the calls
// together and picks the fields. Golden tests (routes-sin.test.mjs) hold the output equal to the old in-page modules.
import { computeBuild, scrollEffect, slotsLeft, itemById, scrollFor, cloneState, RESALE, resaleOf, SLOT_ORDER, TIERS } from "../formulas/sin/build.mjs";
import { damageModel } from "../formulas/sin/optimize.mjs";
import { slotWays, fillBudget, gearTotals } from "../formulas/sin/ranking.mjs";
import { makeCanWear } from "../formulas/sin/wear.mjs";
import { skillEffects, SKILLS } from "../formulas/sin/skills.mjs";
import { weaponHit, againstMob, hitsToKill, levelScale } from "../formulas/damage.mjs";
import { playerHitChance, killOdds } from "../formulas/kill-odds.mjs";
import { totalAccuracy, avoidFromStats } from "../formulas/game-formulas.mjs";

export const STATE_LIMITS = { mobs: 200, deltas: 3000, waysBooks: 1500 };
const L7_MAX = SKILLS.luckySeven.pct.at(-1);
const num = (v) => (Number.isFinite(v) ? v : 0);
const SKILL_DEFAULT = { nimbleBody: 0, keenEyes: 0, luckySeven: 0, clawMastery: 20, criticalThrow: 30, haste: 0 };

/** The part of the state the maths reads, with the skill effects applied the way the page's applyBuffs did. */
export function prepare(input) {
  const state = { ...input.state, character: { ...(input.state?.character || {}) } };
  let skillFx = null;
  if (input.skillLevels) {
    const levels = { ...SKILL_DEFAULT, ...input.skillLevels };
    skillFx = skillEffects(levels);
    Object.assign(state.character, { mastery: skillFx.attackPower, clawMasteryFactor: skillFx.masteryFactor, critSkill: true, critRate: skillFx.critRate, critDmg: skillFx.critDmg, apPerLevel: 5, skillFx });
  }
  const char = { ...(input.char || {}) };
  return { state, char, skillFx };
}

/** Run fn with the market resale share the page measured (restored afterwards). */
export function withResale(share, fn) {
  const prev = RESALE.share;
  if (share > 0.3 && share <= 1) RESALE.share = share;
  try { return fn(); } finally { RESALE.share = prev; }
}

/** The computeBuild result the pages draw: parts keep the item's id and name only. */
export function slimFull(b) {
  const { parts, ...rest } = b;
  return { ...rest, parts: parts.map((p) => ({ ...p, item: { id: p.item.id, name: p.item.name } })) };
}

/** Scroll effect and slots left for every worn slot of a state. */
export function slotsOf(kb, state) {
  const out = {};
  for (const [slot, e] of Object.entries(state.equips || {})) {
    if (!itemById(kb, e?.item)) continue;
    out[slot] = { fx: scrollEffect(kb, slot, e), left: slotsLeft(kb, slot, e) };
  }
  return out;
}

/** Lucky Seven against the monster typed in, plus the stat numbers the stat window shows. */
function damageBlock(b, c, buffs, skillFx) {
  const fx = skillFx || c.skillFx || {}, pct = fx.luckySevenPct || L7_MAX;   // the client: 50 % at level 1, 130 % at level 20 (no skill build typed in: level 20)
  const raw = weaponHit({ weapon: "claw", stats: { luk: b.luk, str: b.str, dex: b.dex }, watk: b.watk, attackPower: b.attackPower, skillPct: pct, attack: "luckySeven" });
  const crit = { rate: b.critRate || 0, damage: b.critDmg || 0 };
  const r = againstMob(raw, { level: c.level, mob: { level: c.mobLevel, def: c.mobDef }, crit });
  const k = c.mobHp > 0 ? hitsToKill(c.mobHp, r) : null;
  const acc = totalAccuracy({ dex: b.dex, level: c.level, luk: b.luk, direct: (b.gear.acc || 0) + num(buffs.acc), nimbleBody: fx.acc ?? 0 });
  const tiles = { l7Pct: pct, hitMin: r.hit.min, critMax: r.crit.max, perCastAvg: r.perCast.avg, defMult: c.mobDef ? 100 / (c.mobDef + 100) : null, levelLessPct: c.mobLevel > c.level ? Math.round((1 - levelScale(c.mobLevel, c.level)) * 100) : null, kill: k };
  const stats = { acc, avoid: avoidFromStats(b.luk, b.dex) + (fx.avoid ?? 0) + num(buffs.avoid), speed: (fx.hasteSpeed ?? 0) + num(buffs.speed), jump: (fx.hasteJump ?? 0) + num(buffs.jump), int: num(c.baseInt) + b.gear.int };
  return { raw, tiles, stats, crit };
}

/** Hit chance, damage and casts to kill for one monster against the current build (the same estimate the page's monster picker showed). */
const ODDS_CACHE = new Map();   // the simulation is 20 000 casts per monster (about 200 ms): remembered per build and monster
function mobOdds(raw, crit, c, acc, mob) {
  const key = JSON.stringify([raw.min, raw.max, raw.avg, raw.hits, crit, c.level, acc, mob]);
  const hit = ODDS_CACHE.get(key); if (hit) return hit;
  const v = mobOddsRun(raw, crit, c, acc, mob);
  if (ODDS_CACHE.size > 2000) ODDS_CACHE.clear();
  ODDS_CACHE.set(key, v);
  return v;
}
function mobOddsRun(raw, crit, c, acc, mob) {
  const r = againstMob(raw, { level: c.level, mob: { level: mob.level, def: mob.defense }, crit });
  const hc = playerHitChance({ accuracy: acc, level: c.level, mobLevel: mob.level, mobAvoid: mob.avoid || 0 });
  const odds = killOdds({ hit: { min: r.hit.min, max: r.hit.max }, critMult: r.hit.max ? r.crit.max / r.hit.max : 1, critRate: crit.rate, hits: r.hits || 1, hitChance: hc, hp: mob.hp });
  return { id: mob.id, hc, hitMin: r.hit.min, critMax: r.crit.max, avg: Number.isFinite(odds.average) ? odds.average : null, casts: odds.casts, never: odds.never };
}

const SIN_SLOTS = new Set(["claw", "gloves", "cape", "earring", "hat", "top", "bottom", "overall", "shoes", "pet"]);
/** What +1 of each stat adds to the average damage, and the cheapest way the market sells that point (was pointValues in planner-view). */
export function pointValues(kb, S) {
  const base = computeBuild(kb, S), c = { ...kb.character, ...(S.character || {}) };
  const itemOf = (e) => kb.items.find((i) => i.id === e?.item);
  const withChar = (patch) => computeBuild(kb, { ...S, character: { ...(S.character || {}), ...patch } }).avg - base.avg;
  const claw = S.equips?.claw;
  const clawWatk = claw ? computeBuild(kb, { ...S, equips: { ...S.equips, claw: { ...claw, override: { ...(claw.override || {}), base: { ...(itemOf(claw)?.base || {}), ...(claw.override?.base || {}), watk: ((claw.override?.base?.watk ?? itemOf(claw)?.base?.watk) || 0) + 1 } } } } }).avg - base.avg : null;
  const rows = [
    { stat: "luk", label: "LUK", gain: withChar({ manual: true, baseLuk: base.baseLuk + 1, baseDex: base.baseDex }) },
    { stat: "dex", label: "DEX", gain: withChar({ manual: true, baseLuk: base.baseLuk, baseDex: base.baseDex + 1 }) },
    { stat: "watk", label: "W.ATK", gain: clawWatk },
    { stat: "critRate", label: "Crit rate (+1%)", gain: withChar({ critRate: num(c.critRate ?? c.base_crit_rate) + 0.01 }) },
    { stat: "critDmg", label: "Crit DMG (+1%)", gain: withChar({ critDmg: num(c.critDmg ?? c.base_crit_dmg) + 0.01 }) },
  ];
  for (const r of rows) {
    let best = null;
    const open = (slot) => { const e = S.equips?.[slot]; return !!e && (slotsLeft(kb, slot, e) ?? 0) > 0; };
    for (const sc of kb.scrolls.filter((x) => x.stat === r.stat && x.price != null && x.gain > 0 && SIN_SLOTS.has(x.slot) && open(x.slot))) {
      const unit = r.stat === "critDmg" || r.stat === "critRate" ? 0.01 : 1;
      const cost = sc.price / (sc.success * (sc.gain / unit));
      if (!best || cost < best.cost) best = { cost, slot: kb.slot_labels[sc.slot] || sc.slot, tier: sc.tier, price: sc.price, success: sc.success };
    }
    r.best = best;
    r.perMeso = best && r.gain > 0 ? r.gain / (best.cost / 1e6) : null;
  }
  return rows;
}

const hubIdOf = (i) => i.hubId || i.live?.hubId || null;
const destroyOf = (tier) => ({ chaos: 0.5 })[tier] ?? 0;   // chaos: 50% on failure (henesys.gg item pages)
const WAY_FIELDS = ["slot", "kind", "what", "damage", "cost", "note", "hubId", "want", "stat"];

/** The pieces a slot's ways are priced for: what you wear, then every piece this character can wear (the page fetches each one's market book). */
export function waysPick(kb, state, canWear) {
  const out = {};
  for (const slot of SLOT_ORDER) {
    const worn = itemById(kb, state.equips?.[slot]?.item);
    const cands = kb.items.filter((i) => i.slot === slot && hubIdOf(i) && !i.variantOf && canWear(i, slot)).sort((x, y) => (y.level ?? 0) - (x.level ?? 0));
    const seen = new Set(), ids = [];
    for (const i of [worn, ...cands]) { const h = i && hubIdOf(i); if (h && !seen.has(h)) { seen.add(h); ids.push(h); } }
    out[slot] = ids;
  }
  return out;
}

/** Every way to add damage, slot by slot, and the budget plan taken from them (was the body of ways.mjs renderWays). books: { hubId: variants book } */
export function waysRun(kb, state, canWear, { budgetLeft = 0, books = {} } = {}) {
  const b = computeBuild(kb, state), model = damageModel(kb, state), totals = gearTotals(b);
  const all = [];
  for (const slot of SLOT_ORDER) {
    const e = state.equips?.[slot], worn = itemById(kb, e?.item), part = b.parts.find((p) => p.slot === slot);
    const scrollsByStat = Object.fromEntries((kb.scroll_stats[slot] || []).map((st) => [st, TIERS.map((t) => { const sc = scrollFor(kb, slot, st, t); return sc && { ...sc, label: t[0].toUpperCase() + t.slice(1) + " " + Math.round(sc.success * 100) + "% " + st, destroyOnFail: sc.destroyOnFail ?? destroyOf(t) }; }).filter(Boolean)]));
    const cands = kb.items.filter((i) => i.slot === slot && hubIdOf(i) && !i.variantOf && canWear(i, slot)).sort((x, y) => (y.level ?? 0) - (x.level ?? 0));
    const seen = new Set(), pick = [];
    for (const i of [worn, ...cands]) { const h = i && hubIdOf(i); if (h && !seen.has(h)) { seen.add(h); pick.push(i); } }
    const candidates = pick.map((i) => ({ name: i.name, hubId: hubIdOf(i), base: i.base || {}, req: i.req || {}, books: books[hubIdOf(i)] || {} }));
    const statsOf = (p) => ({ watk: p?.watk, luk: p?.luk, dex: p?.dex, str: p?.str, critRate: p?.critRate, critDmg: p?.critDmg });
    const worth = (sl) => { const x = state.equips?.[sl], it = itemById(kb, x?.item); return !it ? 0 : x.owned ? resaleOf(it.price) : num(it.price); };
    // an overall takes off the top and bottom (and the other way round): their stats go and their price comes back
    const off = (slot === "overall" ? ["top", "bottom"] : slot === "top" || slot === "bottom" ? ["overall"] : []).filter((sl) => itemById(kb, state.equips?.[sl]?.item));
    const freed = off.reduce((a, sl) => a + worth(sl), 0), removed = off.map((sl) => ({ slot: sl, stats: statsOf(b.parts.find((p) => p.slot === sl)) }));
    const wornInfo = worn ? { name: worn.name, stats: statsOf(part), slotsLeft: slotsLeft(kb, slot, e), resale: worth(slot) + freed, removed } : off.length ? { name: off.join(" and "), stats: {}, resale: freed, removed } : null;
    all.push(...slotWays({ model, totals, slot, worn: wornInfo, scrollsByStat, candidates }));
  }
  const ways = all.filter((w) => w.damage > 0.5 && (!w.piece || canWear({ name: w.what, base: w.piece, req: w.req || {} }, w.slot)));
  const fits = (picks) => {
    const eq = { ...(state.equips || {}) };
    for (const w of picks) if (w.piece && w.hubId) { if (w.slot === "overall") { delete eq.top; delete eq.bottom; } if (w.slot === "top" || w.slot === "bottom") delete eq.overall; eq[w.slot] = { item: "hub-" + w.hubId, scrolls: {}, override: { base: w.piece, slots: 0 } }; }
    const st = { ...state, equips: eq };
    return Object.entries(eq).every(([sl, e]) => { const it = itemById(kb, e.item); return !it || canWear({ ...it, level: null, job: null, gender: null, base: { ...(it.base || {}), ...(e.override?.base || {}) } }, sl, st); });
  };
  const plan = fillBudget(ways, Math.max(0, budgetLeft), fits);
  const rest = [...plan.pick], order = [];
  while (rest.length) { const i = rest.findIndex((w) => fits([...order, w])); order.push(...rest.splice(i < 0 ? 0 : i, 1)); }
  const dependsOn = order.map((w, k) => (w.piece && k > 0 && !fits([w]) ? k : null));
  // JSON has no Infinity: a free way is sent as free with a very large damage per meso
  const rows = ways.map((w) => ({ ...Object.fromEntries(WAY_FIELDS.map((k) => [k, w[k]])), perM: w.perM === Infinity ? 1e15 : w.perM, free: w.perM === Infinity }));
  return { rows, plan: { count: plan.pick.length, order: order.map((w) => ({ what: w.what })), dependsOn, damage: plan.damage, spent: plan.spent } };
}

/**
 * @param {any} input { kb, state, char, gender, pieceJob, resaleShare, skillLevels, buffs, want }
 * want: { mobs: [{id,level,defense,avoid,hp}], deltas: [{slot,item,over}], points, waysPick, ways: { budgetLeft, books } }
 */
export function runSinState(input) {
  const { kb } = input, want = input.want || {};
  return withResale(input.resaleShare, () => {
    const { state, char, skillFx } = prepare(input);
    const buffs = input.buffs || {};
    const b = computeBuild(kb, state);
    const dmg = damageBlock(b, char, buffs, skillFx);
    const out = { build: slimFull(b), skillFx, stats: dmg.stats, tiles: dmg.tiles, slots: slotsOf(kb, state) };
    if (want.mobs?.length) out.mobs = want.mobs.slice(0, STATE_LIMITS.mobs).map((m) => mobOdds(dmg.raw, dmg.crit, char, dmg.stats.acc, m));
    if (want.deltas?.length) {
      out.deltas = want.deltas.slice(0, STATE_LIMITS.deltas).map((d) => {
        const it = itemById(kb, d?.item); if (!it || !d.slot) return null;
        const next = cloneState(state);
        if (d.slot === "overall") { delete next.equips.top; delete next.equips.bottom; }
        if (d.slot === "top" || d.slot === "bottom") delete next.equips.overall;
        next.equips[d.slot] = { item: it.id, scrolls: {}, override: { base: { ...(it.base || {}), ...(d.over || {}) } } };
        return computeBuild(kb, next).avg - b.avg;
      });
    }
    if (want.points) out.points = pointValues(kb, state);
    if (want.waysPick || want.ways) {
      const canWear = makeCanWear(kb, { char, pieceJob: input.pieceJob || "usable", gender: input.gender || "male" }, state);
      if (want.waysPick) out.waysPick = waysPick(kb, state, canWear);
      if (want.ways) out.ways = waysRun(kb, state, canWear, { budgetLeft: num(want.ways.budgetLeft), books: want.ways.books || {} });
    }
    return out;
  });
}

/** The skill table for the page: names, jobs, maximum levels and the text of what each level does (the page draws it, it never computes it). */
export function skillTable() {
  const text = {
    nimbleBody: (fx) => `ACC +${fx.acc}, avoid +${fx.avoid}`, keenEyes: (fx) => `range +${fx.range} px`, luckySeven: (fx) => `${fx.luckySevenPct}% a star`,
    clawMastery: (fx) => `attack +${fx.attackPower}, mastery ${fx.masteryLevel}, retrieve ${Math.round(fx.retrieval * 100)}%`,
    criticalThrow: (fx) => `crit ${Math.round(fx.critRate * 100)}%, +${Math.round(fx.critDmg * 100)}% damage`, haste: (fx) => `speed +${fx.hasteSpeed}, jump +${fx.hasteJump}`,
  };
  return Object.fromEntries(Object.entries(SKILLS).map(([id, k]) => [id, { name: k.name, job: k.job, max: k.max, slug: k.slug, text: Array.from({ length: k.max + 1 }, (_, v) => text[id](skillEffects({ [id]: v }))) }]));
}
