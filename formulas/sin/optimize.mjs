// The cheapest way to damage, worked out for the WHOLE build at once.
// The builder's suggestions are greedy: the best next step, again and again. That misses combinations (a pricier piece that leaves money for
// better scrolls elsewhere, an overall instead of a top and a bottom, a cheaper claw plus more scrolls). This searches the build as one problem:
//
//   per slot   every piece the market lists (clean, pre-scrolled, finished) with 0..n scrolls of the best scroll types (and two types mixed
//              to fill the slots), plus "keep what I wear" and "wear nothing"; replaced gear you own is sold (market price less the fee)
//   across     slots are combined one after another, keeping per cost level the builds with the most damage (a beam), so the number of builds
//              stays small. An overall replaces a top and a bottom: both ways are searched.
//   result     the frontier: for every budget the build with the most average damage, and the cheapest build for every damage level.
//
// Damage is the same formula as computeBuild (checked in tests). Scroll results are random: the numbers are expected values, and `low` is the
// damage you can count on (10th percentile, from the spread of the scrolls' results). Pure: no DOM, no network.
import { starDamage, DEFAULTS } from "./damage.mjs";
import { computeBuild, SLOT_ORDER, TIERS, itemById, scrollFor, scrollEffect, newScrollCost, starCostOf, baseDexNeeded, cloneState, resaleOf } from "./build.mjs";

const num = (v) => (Number.isFinite(v) ? v : 0);

/** The character's fixed numbers, read the way computeBuild reads them. Returns { avg(totals), derivs(totals) }. */
export function damageModel(kb, state) {
  const c = { ...kb.character, ...(state.character || {}) };
  const critOn = c.critSkill !== false;
  const critRate0 = (critOn ? num(c.critRate ?? c.base_crit_rate) : 0) + num(c.buffCritRate), critDmg0 = (critOn ? num(c.critDmg ?? c.base_crit_dmg) : 0) + num(c.buffCritDmg);
  const baseStr = num(c.baseStr ?? c.base_str), manual = !!c.manual;
  const ap = c.mastery != null ? num(c.mastery) + (c.apBuff != null ? num(c.apBuff) : (c.warriorPot ? num(c.warriorPotValue ?? 10) : 0) + (c.cider ? 5 : 0)) : num(c.attackPower ?? c.attack_power) + (c.cider ? 5 : 0);
  const avg = (t) => {
    const autoBaseDex = baseDexNeeded({ gearDexFree: t.dexFree, gearDexReq: t.dexReq, clawReq: c.claw_dex_req ?? 50, clothesReq: c.clothes_dex_req ?? 40 });
    const baseDex = manual ? num(c.baseDex) : autoBaseDex, baseLuk = manual ? num(c.baseLuk) : num(c.pool) - autoBaseDex;
    return starDamage({ wAtk: t.watk, luk: baseLuk + t.luk, strDex: baseStr + t.str + baseDex + t.dexFree + t.dexReq, attackPower: ap, crit: critRate0 + t.critRate, critDmg: critDmg0 + t.critDmg, c: c.clawMasteryFactor != null ? { ...DEFAULTS, clawMastery: c.clawMasteryFactor } : DEFAULTS }).avg;
  };
  // how much one unit of each stat moves the average damage here (to turn the scrolls' spread into a spread of damage)
  const slope = (t, key, d) => (avg({ ...t, [key]: t[key] + d }) - avg(t)) / d;
  return { avg, slope };
}

const ZERO = () => ({ watk: 0, luk: 0, str: 0, dexFree: 0, dexReq: 0, critRate: 0, critDmg: 0 });
const add = (a, b) => ({ watk: a.watk + b.watk, luk: a.luk + b.luk, str: a.str + b.str, dexFree: a.dexFree + b.dexFree, dexReq: a.dexReq + b.dexReq, critRate: a.critRate + b.critRate, critDmg: a.critDmg + b.critDmg });
const DEX_FREE = new Set(["earring", "cape", "overall", "shoes"]);

/** The stat vector of a piece (its base stats) plus the expected gain of its scrolls. stat: "watk" | "luk" | "dex" | "critRate" | "critDmg" | "str". */
function vector(slot, base, scrollGain) {
  const v = ZERO();
  v.watk = num(base.watk); v.luk = num(base.luk); v.str = num(base.str); v.critRate = num(base.critRate); v.critDmg = num(base.critDmg);
  const dex = num(base.dex);
  if (DEX_FREE.has(slot)) v.dexFree = dex; else v.dexReq = dex;
  for (const [stat, g] of Object.entries(scrollGain || {})) {
    if (stat === "dex") { if (DEX_FREE.has(slot)) v.dexFree += g; else v.dexReq += g; } else if (stat in v) v[stat] += g;
  }
  return v;
}

/** The scroll types worth filling slots with: per stat, the two tiers that give the most expected stat per meso. */
function scrollTypes(kb, slot) {
  const out = [];
  for (const stat of kb.scroll_stats[slot] || []) {
    const list = TIERS.map((tier) => scrollFor(kb, slot, stat, tier)).filter((x) => x && x.price != null && x.price > 0 && x.gain > 0);
    list.sort((a, b) => (b.success * b.gain) / b.price - (a.success * a.gain) / a.price);
    for (const sc of list.slice(0, 2)) out.push({ stat, sc });
  }
  return out;
}

/** Every candidate for one slot: { cost, vec, v (variance of the stats), pick }. */
function slotCandidates(kb, state, slot, { canWear }) {
  const e = state.equips?.[slot], cur = itemById(kb, e?.item);
  const out = [];
  const credit = cur && e?.owned && cur.price ? resaleOf(cur.price) : 0;       // gear you own and replace is sold
  // keep what you wear, exactly as it is (an owned piece is already paid for)
  if (cur) {
    const fx = scrollEffect(kb, slot, e), b = { ...(cur.base || {}), ...(e.override?.base || {}) };
    const owned = !!e.owned;
    const gain = fx.stat ? { [fx.stat]: fx.gain } : {};
    const varW = 0;
    out.push({ keep: true, cost: (owned ? 0 : cur.price ?? 0) + newScrollCost(kb, slot, e, fx), vec: vector(slot, b, gain), varStat: { [fx.stat || "watk"]: varW }, pick: { slot, keep: true, item: cur.id, name: cur.name, scrolls: { ...(e.scrolls || {}) }, scrollStat: e.scrollStat || fx.stat } });
  }
  out.push({ none: true, cost: -credit, vec: ZERO(), varStat: {}, pick: { slot, none: true } });
  const types = scrollTypes(kb, slot);
  for (const it of kb.items) {
    if (it.slot !== slot || it.price == null || !(it.price > 0)) continue;
    if (canWear && !canWear(it, slot, state)) continue;
    const same = cur && cur.id === it.id;
    const itemCost = (same && e?.owned ? 0 : it.price) - (same ? 0 : credit);
    const room = it.slots == null ? 0 : it.slots;
    const base = it.base || {};
    out.push({ cost: itemCost, vec: vector(slot, base, null), varStat: {}, pick: { slot, item: it.id, name: it.name, scrolls: {}, scrollStat: null } });
    if (!room || room > 12) continue;
    const price = it.price;
    const scrollCost = (sc) => sc.price + (1 - sc.success) * (sc.destroyOnFail || 0) * price;
    for (const { stat, sc } of types) {
      for (let k = 1; k <= room; k++) {
        const g = k * sc.success * sc.gain, v = k * sc.success * (1 - sc.success) * sc.gain * sc.gain;
        out.push({ cost: itemCost + k * scrollCost(sc), vec: vector(slot, base, { [stat]: g }), varStat: { [stat]: v }, pick: { slot, item: it.id, name: it.name, scrolls: { [sc.tier]: k }, scrollStat: stat } });
      }
    }
    // two scroll types of one stat that fill every slot (for example some Greater and the rest Lesser)
    for (const stat of new Set(types.map((x) => x.stat))) {
      const ts = types.filter((x) => x.stat === stat);
      for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
        const A = ts[i].sc, B = ts[j].sc;
        for (let k = 1; k < room; k++) {
          const g = k * A.success * A.gain + (room - k) * B.success * B.gain;
          const v = k * A.success * (1 - A.success) * A.gain ** 2 + (room - k) * B.success * (1 - B.success) * B.gain ** 2;
          out.push({ cost: itemCost + k * scrollCost(A) + (room - k) * scrollCost(B), vec: vector(slot, base, { [stat]: g }), varStat: { [stat]: v }, pick: { slot, item: it.id, name: it.name, scrolls: { [A.tier]: k, [B.tier]: room - k }, scrollStat: stat } });
        }
      }
    }
  }
  return out;
}

/** Keep, per cost bucket, the `top` candidates with the most damage (scored against the rest of the current build). */
function prune(cands, score, { buckets, top, lo, hi }) {
  if (cands.length <= buckets * top) return cands;
  const span = Math.max(1, hi - lo), by = new Map();
  for (const c of cands) {
    const b = Math.min(buckets - 1, Math.max(0, Math.floor(((c.cost - lo) / span) * buckets)));
    if (!by.has(b)) by.set(b, []);
    by.get(b).push(c);
  }
  const kept = [];
  for (const arr of by.values()) { arr.sort((a, b) => score(b) - score(a) || a.cost - b.cost); kept.push(...arr.slice(0, top)); }
  for (const c of cands) if (c.keep || c.none) kept.push(c);
  return [...new Set(kept)];
}

function search(kb, state, slots, { budget, canWear, beam, buckets, model, starCands }) {
  let layer = [{ cost: 0, t: ZERO(), picks: [], varW: 0, varStat: {} }];
  // stars first (a "slot" that adds W.ATK)
  const groups = [{ name: "stars", cands: starCands }, ...slots.map((slot) => ({ name: slot, cands: slotCandidates(kb, state, slot, { canWear }) }))];
  const lo = Math.min(0, ...groups.flatMap((g) => g.cands.map((c) => c.cost))) * 1, hiBound = budget * 1.0001 + 1;
  for (const g of groups) {
    const next = [];
    // candidates are scored on what they add to a typical build (the current one) so the bucket keeps the useful ones
    const ref = layer.reduce((b, s) => (!b || model.avg(s.t) > model.avg(b.t) ? s : b), null)?.t || ZERO();
    const base = model.avg(ref);
    const score = (c) => model.avg(add(ref, c.vec)) - base;
    const cands = prune(g.cands, score, { buckets: 70, top: 6, lo: Math.min(lo, 0), hi: Math.max(hiBound, 1) });
    for (const s of layer) for (const c of cands) {
      const cost = s.cost + c.cost;
      if (cost > hiBound) continue;
      next.push({ cost, t: add(s.t, c.vec), picks: [...s.picks, c.pick], varStat: mergeVar(s.varStat, c.varStat) });
    }
    // keep per cost bucket the builds with the most damage
    layer = prune(next, (x) => model.avg(x.t), { buckets, top: beam, lo: Math.min(lo, 0), hi: Math.max(hiBound, 1) });
  }
  return layer;
}
const mergeVar = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) o[k] = (o[k] || 0) + v; return o; };

/**
 * optimizeBuild(kb, state, { budget, canWear }) -> { frontier, best, current }
 *   frontier: [{ cost, avg, low, picks }] cheapest first, each with more damage than the one before
 *   best:     the frontier build with the most damage that fits the budget (verified with computeBuild)
 *   current:  what you wear now { cost, avg }
 * Options: beam (builds kept per cost level, default 4), buckets (cost levels, default 150).
 */
export function optimizeBuild(kb, state, { budget = Infinity, canWear = null, beam = 4, buckets = 150 } = {}) {
  const model = damageModel(kb, state);
  const current = computeBuild(kb, state);
  const cap = Number.isFinite(budget) ? budget : current.cost.total * 5 + 5e7;
  // stars: the ones you throw now, or any set the market lists
  const cur = state.stars;
  /** @type {Array<{ none?: boolean, keep?: boolean, cost: number, vec: any, varStat: any, pick: any }>} */
  const starCands = [{ none: true, cost: 0, vec: ZERO(), varStat: {}, pick: { slot: "stars", none: true } }];
  for (const s of kb.stars) {
    if (s.watk == null || starCostOf(s) == null) continue;
    // the sets needed to reach the star target (about 2000): cheapest total for that many stars, not a fixed 3 sets for every type
    const target = num(state.starsTarget) || 2000;
    const n = s.per_set > 0 ? Math.ceil(target / s.per_set) : (num(cur?.sets) || s.sets_in_plan || 3);
    starCands.push({ keep: cur?.id === s.id, cost: starCostOf(s) * n, vec: { ...ZERO(), watk: s.watk }, varStat: {}, pick: { slot: "stars", star: s.id, name: s.name, sets: n } });
  }
  const worn = SLOT_ORDER.filter((s) => kb.items.some((i) => i.slot === s) || state.equips?.[s]);
  const noOverall = worn.filter((s) => s !== "overall"), overallOnly = worn.filter((s) => s !== "top" && s !== "bottom");
  const finals = [];
  // a second search up to 4x the budget, so the frontier also answers bigger budgets (the first keeps its fine cost steps)
  for (const top of Number.isFinite(budget) ? [cap, cap * 4] : [cap]) for (const slots of [noOverall, overallOnly]) finals.push(...search(kb, state, slots, { budget: top, canWear, beam, buckets, model, starCands }));
  // frontier: more damage for more mesos
  const withAvg = finals.map((s) => {
    const avg = model.avg(s.t);
    // the spread of the scrolls' results turned into a spread of damage; the damage you can count on is 1.28 spreads below the average
    let varD = 0;
    for (const [stat, v] of Object.entries(s.varStat)) { const key = stat === "dex" ? "dexReq" : stat; if (key in s.t) varD += (model.slope(s.t, key, 1) ** 2) * v; }
    return { cost: s.cost, avg, low: avg - 1.2816 * Math.sqrt(varD), sd: Math.sqrt(varD), picks: s.picks.filter((p) => !p.none), t: s.t };
  }).sort((a, b) => a.cost - b.cost || b.avg - a.avg);
  const frontier = [];
  for (const f of withAvg) if (!frontier.length || f.avg > frontier[frontier.length - 1].avg + 1e-9) frontier.push(f);
  const fits = frontier.filter((f) => f.cost <= cap + 1e-6);
  const best = fits[fits.length - 1] || null;
  return { frontier, best, current: { cost: current.cost.total, avg: current.avg }, model };
}

/** The state that a frontier build describes, to check it with computeBuild or to show it. */
export function stateFor(kb, state, build) {
  const next = cloneState(state);
  next.equips = {};
  for (const p of build.picks) {
    if (p.slot === "stars") { if (p.star) next.stars = { id: p.star, sets: p.sets }; continue; }
    if (p.keep) { next.equips[p.slot] = { ...(state.equips?.[p.slot] || {}), scrolls: { ...(state.equips?.[p.slot]?.scrolls || {}) } }; continue; }
    next.equips[p.slot] = { item: p.item, scrolls: { ...p.scrolls }, scrollStat: p.scrollStat || undefined };
  }
  if (!build.picks.some((p) => p.slot === "stars")) next.stars = state.stars;
  return next;
}

/** The cheapest build that reaches an average damage (null when nothing in budget gets there). */
export function cheapestFor(frontier, targetAvg) { return frontier.find((f) => f.avg >= targetAvg) || null; }
