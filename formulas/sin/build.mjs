// The Sin Builder's maths: what a set of equipment gives, what it costs, and which upgrade is the best next buy.
// Pure functions (no DOM, no network), tested in tests/build.test.mjs. Data shapes come from data/knowledge/sin.json.
//
// state = {
//   character: { pool, baseStr, attackPower, cider, critRate, critDmg },      pool = LUK + DEX ability points to share
//   equips:    { claw: { item: "steel-slain-clean-34", scrolls: { lesser: 7 }, scrollStat?: "watk" }, gloves: {...}, ... },
//   stars:     { id: "icicle", sets: 3 },
// }
import { starDamage, DEFAULTS } from "./damage.mjs";
import { MARKET_TAX } from "../../../../../shared/js/market-tax.mjs";

export const SLOT_ORDER = ["claw", "gloves", "cape", "earring", "top", "bottom", "hat", "overall", "shoes", "pet"];
export const TIERS = ["lesser", "intermediate", "greater", "chaos"];
// Items with no DEX requirement of their own count first when wearing the gear (workbook Notes); the rest need DEX to wear.
export const DEX_FREE_SLOTS = new Set(["earring", "cape", "overall", "shoes"]);

const num = (v) => (Number.isFinite(v) ? v : 0);
/** What selling a piece you own really brings: the market keeps a fee, and a sale pays only a share of the asked price (the app sets `share` from what the hub measured). */
export const RESALE = { fee: MARKET_TAX, share: 1 };
export const resaleOf = (price) => (price > 0 ? price * (1 - RESALE.fee) * RESALE.share : 0);
export const itemById = (kb, id) => kb.items.find((i) => i.id === id) || null;
export const scrollFor = (kb, slot, stat, tier) => kb.scrolls.find((s) => s.slot === slot && s.stat === stat && s.tier === tier) || null;
/** What a set costs: the market's usual price when the hub has it (the same number the page shows), else the knowledge base price. */
export const starCostOf = (s) => s.live_price ?? s.price_per_set;
export const starSet = (kb, id) => kb.stars.find((s) => s.id === id) || null;

/** Scrolls the slot's item can take: the item's slots minus the ones already used (null slots = unknown, no cap). */
export const itemSlots = (item, entry) => (entry?.override?.slots != null ? entry.override.slots : item?.slots ?? null);
export function slotsLeft(kb, slot, entry) {
  const item = itemById(kb, entry?.item);
  const total = itemSlots(item, entry);
  if (!item || total == null) return null;
  const used = TIERS.reduce((a, t) => a + num(entry.scrolls?.[t]), 0);
  return total - used;
}

/** Expected stat gain and cost of the scrolls on one slot. A failed scroll still costs its price and burns its slot. */
export function scrollEffect(kb, slot, entry) {
  const stat = entry?.scrollStat || kb.scroll_stats[slot]?.[0] || null;
  const out = { stat, gain: 0, cost: 0, count: 0, missingPrice: false };
  if (!stat) return out;
  for (const t of TIERS) {
    const n = num(entry.scrolls?.[t]);
    if (!n) continue;
    const s = scrollFor(kb, slot, stat, t);
    if (!s) continue;
    out.count += n;
    out.gain += n * s.success * s.gain;
    if (s.price == null) out.missingPrice = true; else out.cost += n * (s.price + (1 - s.success) * (s.destroyOnFail || 0) * (itemById(kb, entry?.item)?.price || 0));   // a failed chaos scroll can destroy the item: its price is at risk
  }
  return out;
}

/** What the scrolls still to be bought cost: on a piece you own, only the ones added to those already on it. */
export function newScrollCost(kb, slot, e, fx = scrollEffect(kb, slot, e)) {
  if (!e?.owned || !e.ownedScrolls) return fx.cost;
  let had; try { had = JSON.parse(e.ownedScrolls) || {}; } catch { return fx.cost; }
  const scrolls = Object.fromEntries(TIERS.map((t) => [t, Math.max(0, num(e.scrolls?.[t]) - num(had[t]))]));
  return scrollEffect(kb, slot, { ...e, scrolls }).cost;
}

/** DEX needed from base ability points so the claw (50 DEX) and the level 50 clothes (40 DEX) can be worn. */
export function baseDexNeeded({ gearDexFree = 0, gearDexReq = 0, clawReq = 50, clothesReq = 40 }) {
  return Math.max(0, clawReq - gearDexFree - gearDexReq, clothesReq - gearDexFree);
}

export function computeBuild(kb, state) {
  const c = { ...kb.character, ...(state.character || {}) };
  const parts = [];
  const critOn = c.critSkill !== false;
  let watk = 0, gearLuk = 0, gearStr = 0, gearInt = 0, dexFree = 0, dexReq = 0, critRate = (critOn ? num(c.critRate ?? c.base_crit_rate) : 0) + num(c.buffCritRate), critDmg = (critOn ? num(c.critDmg ?? c.base_crit_dmg) : 0) + num(c.buffCritDmg);   // + crit potions
  let itemCost = 0, scrollCost = 0, starCost = 0;
  const missing = [];
  let reqClaw = null, reqOther = null;
  for (const slot of SLOT_ORDER) {
    const e = state.equips?.[slot];
    const item = itemById(kb, e?.item);
    if (!item) continue;
    const fx = scrollEffect(kb, slot, e);
    const b = { ...(item.base || {}), ...(e.override?.base || {}) };
    const part = { slot, item, scrolls: fx, watk: num(b.watk), luk: num(b.luk), str: num(b.str), int: num(b.int), dex: num(b.dex), critRate: num(b.critRate), critDmg: num(b.critDmg) };
    if (fx.stat === "watk") part.watk += fx.gain;
    if (fx.stat === "luk") part.luk += fx.gain;
    if (fx.stat === "dex") part.dex += fx.gain;
    if (fx.stat === "critRate") part.critRate += fx.gain;
    if (fx.stat === "critDmg") part.critDmg += fx.gain;
    watk += part.watk; gearLuk += part.luk; gearStr += part.str; gearInt += part.int; critRate += part.critRate; critDmg += part.critDmg;
    if (DEX_FREE_SLOTS.has(slot)) dexFree += part.dex; else dexReq += part.dex;
    // the real DEX each worn piece needs (hub item requirements); the claw and the rest are kept apart
    { const rd = Number(item.req?.dex); if (Number.isFinite(rd) && rd > 0) { if (slot === "claw") reqClaw = Math.max(reqClaw ?? 0, rd); else reqOther = Math.max(reqOther ?? 0, rd); } }
    // gear you already own (and scrolls already on it) is not paid for again
    const owned = !!e.owned, ownedScrolls = owned && e.ownedScrolls === JSON.stringify(e.scrolls || {});
    const toBuy = newScrollCost(kb, slot, e, fx);
    if (!owned) { if (item.price == null) missing.push(`${item.name}: no price`); else itemCost += item.price; }
    if (fx.missingPrice && !ownedScrolls) missing.push(`${slot} scroll: no price`);
    scrollCost += toBuy;
    part.cost = (owned || item.price == null ? 0 : item.price) + toBuy; part.owned = owned;
    parts.push(part);
  }
  const star = starSet(kb, state.stars?.id);
  let starWatk = 0, starsTotal = 0;
  if (star) {
    starWatk = star.watk;
    watk += starWatk;
    const sets = num(state.stars.sets);
    starCost = sets * starCostOf(star);
    starsTotal = star.per_set ? sets * star.per_set : null;
  }
  const autoBaseDex = baseDexNeeded({ gearDexFree: dexFree, gearDexReq: dexReq, clawReq: reqClaw ?? c.claw_dex_req ?? 50, clothesReq: reqOther ?? c.clothes_dex_req ?? 40 });
  // Stats: either you set your own base stats (manual) or the best split of the pool is worked out for you.
  const manual = !!c.manual;
  const baseDex = manual ? num(c.baseDex) : autoBaseDex;
  const baseLuk = manual ? num(c.baseLuk) : num(c.pool) - autoBaseDex;
  const baseStr = num(c.baseStr ?? c.base_str);
  const luk = baseLuk + gearLuk;
  const dex = baseDex + dexFree + dexReq;
  const str = baseStr + gearStr;
  const ap = c.mastery != null ? num(c.mastery) + (c.apBuff != null ? num(c.apBuff) : (c.warriorPot ? num(c.warriorPotValue ?? 10) : 0) + (c.cider ? 5 : 0)) : num(c.attackPower ?? c.attack_power) + (c.cider ? 5 : 0);
  const dmg = starDamage({ wAtk: watk, luk, strDex: str + dex, attackPower: ap, crit: critRate, critDmg, c: c.clawMasteryFactor != null ? { ...DEFAULTS, clawMastery: c.clawMasteryFactor } : DEFAULTS });
  const wear = [];   // no wear warnings: the old DEX / level rules were wrong for some items (a level 40 claw needs 40 DEX, not 50)
  return {
    watk, luk, dex, str, strDex: str + dex, baseDex, baseLuk, baseStr, autoBaseDex, gear: { luk: gearLuk, str: gearStr, int: gearInt, dex: dexFree + dexReq }, critRate, critDmg, attackPower: ap, starWatk, starsTotal,
    min: dmg.min, max: dmg.max, avg: dmg.avg, parts, wear, missing,
    cost: { items: itemCost, scrolls: scrollCost, stars: starCost, total: itemCost + scrollCost + starCost },
  };
}

// A copy of the parts of a state a suggestion changes (equipment entries, their scrolls, stars). Much cheaper than a JSON round trip, which mattered: it ran for every candidate piece.
export const cloneState = (s) => ({ ...s, equips: Object.fromEntries(Object.entries(s.equips || {}).map(([k, v]) => [k, { ...v, scrolls: { ...(v.scrolls || {}) } }])), stars: s.stars ? { ...s.stars } : s.stars });

/**
 * The best next buys: every swap of an item and every extra scroll, scored by the average damage it adds per million
 * meso it costs, limited to what the budget left can pay. Expected values only: a failed scroll burns its slot.
 */
/** The stats a slot may still be scrolled with: once it has scrolls, only theirs (a build holds one scroll stat per slot). */
const openStats = (kb, slot, e) => {
  const all = kb.scroll_stats[slot] || [];
  return TIERS.some((t) => num(e?.scrolls?.[t]) > 0) ? [e.scrollStat || all[0]] : all;
};

/** For one slot: the scrolls to fill remaining slots with: per stat the two tiers with the most expected stat for the meso (a sure +1 and a risky +5 are both worth a look). */
function fillScrolls(kb, slot) {
  const out = [];
  for (const stat of kb.scroll_stats[slot] || []) {
    const list = TIERS.map((tier) => scrollFor(kb, slot, stat, tier)).filter((x) => x && x.price != null && x.price > 0 && x.gain > 0);
    list.sort((a, b) => (b.success * b.gain) / b.price - (a.success * a.gain) / a.price);
    for (const sc of list.slice(0, 2)) out.push({ stat, sc });
  }
  return out;
}
const scrollLabel = (sc, tier) => sc.name || (tier + " " + sc.stat + " scroll");

function* suggestGen(kb, state, { budgetLeft = Infinity, limit = 10, canWear = null } = {}) {
  const base = computeBuild(kb, state);
  const out = [];
  const push = (label, cost, next, extra = {}) => {
    if (!(cost > 0) || cost > budgetLeft) return;      // too dear (or free): no need to work out its damage
    const b = computeBuild(kb, next);
    const gain = b.avg - base.avg;
    if (!(gain > 0.001) || !(cost > 0) || cost > budgetLeft) return;
    const deltas = { avg: gain, watk: b.watk - base.watk, luk: b.luk - base.luk, dex: b.dex - base.dex, str: b.str - base.str, critRate: b.critRate - base.critRate, critDmg: b.critDmg - base.critDmg };
    out.push({ label, cost, gain, gainPct: base.avg ? gain / base.avg : null, perMillion: gain / (cost / 1e6), after: b.avg, next, deltas, ...extra });
  };
  // 1) swap the item in a slot
  for (const slot of SLOT_ORDER) {
    const cur = itemById(kb, state.equips?.[slot]?.item);
    for (const it of kb.items.filter((i) => i.slot === slot && i.id !== cur?.id && i.price != null && (!canWear || canWear(i, slot, state)))) {
      yield;
      const next = cloneState(state);
      next.equips = next.equips || {};
      const left = it.slots == null ? Infinity : it.slots;   // a new piece starts clean: scrolls stay on the one they were used on
      next.equips[slot] = { item: it.id, scrolls: {} };
      // an overall replaces top and bottom (and the other way round): the pieces that go off are refunded in the net cost
      // gear you own is sold (after tax); a planned piece not bought yet is simply not paid, with its scrolls
      const saved = (s2) => { const e2 = state.equips?.[s2], o = itemById(kb, e2?.item); return !o ? 0 : e2.owned ? resaleOf(o.price) : num(o.price) + scrollEffect(kb, s2, e2).cost; };
      let freed = saved(slot);
      const drop = (s2) => { if (itemById(kb, next.equips[s2]?.item)) { freed += saved(s2); delete next.equips[s2]; } };
      if (slot === "overall") { drop("top"); drop("bottom"); } else if (slot === "top" || slot === "bottom") drop("overall");
      const cost = it.price - freed;
      push(`${cur ? "Swap" : "Add"} ${kb.slot_labels[slot]}: ${it.name}`, cost, next, { slot, kind: "item", item: it.id });
      // buy it and scroll every open slot (clean piece: all its slots; a pre-scrolled one: what is left): the whole way to a finished piece
      if (left > 0 && left <= 12 && cost < budgetLeft) for (const { stat, sc } of fillScrolls(kb, slot)) {
        if (cost + left * sc.price > budgetLeft) continue;
        yield;
        const n2 = cloneState(next);
        n2.equips[slot] = { ...n2.equips[slot], scrollStat: stat, scrolls: { ...(n2.equips[slot].scrolls || {}), [sc.tier]: num((n2.equips[slot].scrolls || {})[sc.tier]) + left } };
        const c2 = cost + left * (sc.price + (1 - sc.success) * (sc.destroyOnFail || 0) * it.price);
        push(`${cur ? "Swap" : "Add"} ${kb.slot_labels[slot]}: ${it.name}, then ${left}× "${scrollLabel(sc, sc.tier)}" (${Math.round(sc.success * 100)}%)`, c2, n2, { slot, kind: "combo", item: it.id, stat, tier: sc.tier, count: left, scrollName: scrollLabel(sc, sc.tier), buys: true });
      }
    }
  }
  // 2) one more scroll on a slot that has room
  for (const slot of SLOT_ORDER) {
    const e = state.equips?.[slot];
    if (!e) continue;
    const room = slotsLeft(kb, slot, e);
    if (room !== null && room <= 0) continue;
    for (const stat of openStats(kb, slot, e)) for (const tier of TIERS) {
      const s = scrollFor(kb, slot, stat, tier);
      if (!s || s.price == null) continue;
      yield;
      const next = cloneState(state);
      next.equips[slot].scrollStat = stat;
      next.equips[slot].scrolls = { ...(next.equips[slot].scrolls || {}) };
      next.equips[slot].scrolls[tier] = num(next.equips[slot].scrolls[tier]) + 1;
      push(`${kb.slot_labels[slot]}: use "${s.name || tier + " " + stat + " scroll"}" (${Math.round(s.success * 100)}%)${s.destroyOnFail ? ", destroys the item " + Math.round((1 - s.success) * s.destroyOnFail * 100) + "% of the time" : ""}`, s.price, next, { slot, kind: "scroll", stat, tier, scrollName: s.name });
    }
  }
  // 2b) use up every open slot of a piece you already wear with one scroll
  for (const slot of SLOT_ORDER) {
    const e = state.equips?.[slot];
    if (!e) continue;
    const room = slotsLeft(kb, slot, e);
    if (room == null || room < 2 || room > 12) continue;
    for (const { stat, sc } of fillScrolls(kb, slot).filter((x) => openStats(kb, slot, e).includes(x.stat))) {
      yield;
      const next = cloneState(state);
      next.equips[slot].scrollStat = stat;
      next.equips[slot].scrolls = { ...(next.equips[slot].scrolls || {}), [sc.tier]: num((next.equips[slot].scrolls || {})[sc.tier]) + room };
      const it = itemById(kb, e.item);
      push(`${kb.slot_labels[slot]}: use the last ${room} slots on "${scrollLabel(sc, sc.tier)}" (${Math.round(sc.success * 100)}%)`, room * (sc.price + (1 - sc.success) * (sc.destroyOnFail || 0) * (it?.price || 0)), next, { slot, kind: "combo", item: e.item, stat, tier: sc.tier, count: room, scrollName: scrollLabel(sc, sc.tier), buys: false });
    }
  }
  // 3) star sets
  const curStar = starSet(kb, state.stars?.id);
  // the stars you want in total (about 2000): sets = enough to reach it, and the star type is chosen by cost per star, not by name
  const want = num(state.starsTarget) || 2000;
  for (const s of kb.stars) {
    if (s.id === curStar?.id) continue;
    const per = num(s.per_set), sets = per > 0 ? Math.ceil(want / per) : (num(state.stars?.sets) || s.sets_in_plan || 3);
    const next = cloneState(state);
    next.stars = { id: s.id, sets };
    push(`Stars: ${s.name} × ${sets} sets`, starCostOf(s) * sets - (curStar ? starCostOf(curStar) * num(state.stars?.sets) : 0), next, { kind: "stars", star: s.id });
  }
  out.sort((a, b) => b.perMillion - a.perMillion);
  return { base, suggestions: out.slice(0, limit) };
}
/** Runs to the end at once (tests, small jobs). */
export function suggestUpgrades(kb, state, opts) { const g = suggestGen(kb, state, opts); let r; do { r = g.next(); } while (!r.done); return r.value; }
/** Same result, but hands control back to the page between candidates whenever `pace()` returns a promise, so the page never freezes. */
export async function suggestUpgradesAsync(kb, state, opts, pace) { const g = suggestGen(kb, state, opts); for (;;) { const r = g.next(); if (r.done) return r.value; const w = pace?.(); if (w) await w; } }

/** Price per star of a set, to compare sets of different sizes (null when the set size is not known). */
export const pricePerStar = (s) => (s.per_set ? starCostOf(s) / s.per_set : null);

/** How many sets reach a target number of stars. */
export function setsFor(target, perSet) {
  if (!(perSet > 0) || !(target > 0)) return null;
  const sets = Math.ceil(target / perSet);
  return { sets, total: sets * perSet, over: sets * perSet - target };
}

