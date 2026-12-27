// Every way to add damage, slot by slot, ranked by damage per meso. Pure: the app passes the build, the market data and the scroll prices.
//
//  scroll    one more scroll on what you wear: expected damage = success x the damage of its gain (a failed scroll adds nothing)
//  replace   buy a clean variant (below / base / above average) of a piece for the slot, fill its slots with the scroll that gives the most
//            expected stat per meso (chaos included when its real price makes it so, its destroy chance counted), sell what you wear
//  bargain   a clean variant listed below what that exact state sold for (sales cross-referenced with asks)
// Damage comes from the Sin Builder's own formula (optimize.mjs damageModel), so a point of crit is worth what it is worth in this build.
import { damageModel } from "./optimize.mjs";
import { resaleOf } from "./build.mjs";

const num = (v) => (Number.isFinite(v) ? v : 0);
const DEX_FREE = new Set(["earring", "cape", "overall", "shoes"]);
// hub market data gives crit in percent points (1 = 1%); the Sin Builder works in fractions (0.01)
export const hubUnit = (k) => (k === "critRate" || k === "critDmg" || k === "critDamage" ? 0.01 : 1);
const KEY = { watk: "watk", luk: "luk", str: "str", critRate: "critRate", critDmg: "critDmg", critDamage: "critDmg" };

/** The gear totals damageModel reads, from computeBuild parts (character base crit is added by damageModel itself). */
export function gearTotals(build) {
  const t = { watk: num(build.starWatk), luk: 0, str: 0, dexFree: 0, dexReq: 0, critRate: 0, critDmg: 0 };
  for (const p of build.parts || []) {
    t.watk += num(p.watk); t.luk += num(p.luk); t.str += num(p.str); t.critRate += num(p.critRate); t.critDmg += num(p.critDmg);
    if (DEX_FREE.has(p.slot)) t.dexFree += num(p.dex); else t.dexReq += num(p.dex);
  }
  return t;
}

/** Damage change for a change of stats { watk: +2, critRate: +1, dex: ... } in a slot. */
export function damageOf(model, totals, slot, delta, removed = []) {
  const t = { ...totals };
  const apply = (at, d, sign) => { for (const [k, v] of Object.entries(d)) { if (k === "dex") t[DEX_FREE.has(at) ? "dexFree" : "dexReq"] += sign * num(v); else if (KEY[k]) t[KEY[k]] += sign * num(v); } };
  apply(slot, delta, 1);
  for (const r of removed) apply(r.slot, r.stats, -1);   // pieces that come off with this one (an overall against top and bottom)
  return model.avg(t) - model.avg(totals);
}

/** The scroll with the most expected stat per meso, counting an item lost to a chaos scroll as its buy price lost. */
export function bestScroll(scrolls, itemPrice = 0) {
  let best = null;
  for (const s of scrolls) {
    if (!(s.price > 0) || !(s.gain > 0)) continue;
    const cost = s.price + (1 - s.success) * num(s.destroyOnFail) * itemPrice;
    const per = (s.success * s.gain) / cost;
    if (!best || per > best.per) best = { ...s, per, cost };
  }
  return best;
}

/**
 * ways for one slot. opts: { model, totals, slot, worn: { name, stats, slotsLeft, resale }, scrollsByStat: { stat: [scroll] },
 *   candidates: [{ name, hubId, base: { stat: v }, slots, books: { stat: variantBook } }] }
 * Returns [{ slot, kind, what, stat, damage, cost, perM (damage per 1M mesos), note }].
 */
export function slotWays({ model, totals, slot, worn, scrollsByStat, candidates = [] }) {
  const out = [];
  for (const [stat, set] of Object.entries(scrollsByStat)) {
    if (!(worn?.slotsLeft > 0)) break;
    for (const s of set) {
      if (!(s.price > 0) || !(s.gain > 0)) continue;
      const lost = num(s.destroyOnFail) * (1 - s.success);
      const dmg = s.success * damageOf(model, totals, slot, { [stat]: s.gain }) - lost * damageOf(model, totals, slot, Object.fromEntries(Object.entries(worn.stats || {}).map(([k, v]) => [k, -v])));
      out.push({ slot, kind: "scroll", uses: 1, what: `${s.label} on ${worn.name}`, stat, damage: dmg, cost: s.price, note: lost ? `${Math.round(lost * 100)}% chance the item is lost` : `about ${Math.round(1 / s.success)} tries for one success` });
      // every slot left with this scroll (no item loss): a cheap low-chance scroll is worth it over many tries, e.g. 7 slots of 10%
      const n = worn.slotsLeft;
      if (n > 1 && !lost) out.push({ slot, kind: "scroll all", uses: n, what: `${n}× ${s.label} on ${worn.name}`, stat, damage: damageOf(model, totals, slot, { [stat]: n * s.success * s.gain }), cost: n * s.price, note: `expected +${Math.round(n * s.success * s.gain * 100) / 100} ${stat} (${Math.round(n * s.success * 10) / 10} successes in ${n})` });
    }
  }
  for (const c of candidates) {
    for (const [stat, book] of Object.entries(c.books || {})) {
            // every place to start: clean rolls (all slots left) and partly or fully scrolled items, each filled with the best scroll per meso
      const starts = [...book.variants.map((v) => ({ ...v, s: book.slots, kind: `${v.label}, clean` })), ...(book.scrolled || []).map((v) => ({ ...v, kind: `${v.label}, ${v.s} of ${book.slots} slots left` }))];
      for (const v of starts) {
        if (!(v.price > 0)) continue;
        // filling its slots: the scroll with the most damage per meso, of any stat this slot takes; a chaos scroll risks this piece's price
        let sc = null, scStat = null, scPer = 0;
        for (const [st2, set2] of Object.entries(scrollsByStat)) { const b2 = bestScroll(set2, v.price); if (!b2) continue; const per = (b2.success * damageOf(model, totals, slot, { [st2]: b2.gain })) / b2.cost; if (per > scPer) { sc = b2; scStat = st2; scPer = per; } }
        const fill = sc ? v.s * sc.success * sc.gain : 0, fillCost = sc ? v.s * sc.cost : 0;
        const K = stat === "critDamage" ? "critDmg" : stat, delta = Object.fromEntries(Object.entries(c.base || {}).filter(([k]) => k in KEY || k === "dex"));
        delta[K] = num(delta[K]) + v.g * hubUnit(stat); if (scStat) delta[scStat] = num(delta[scStat]) + fill;
        // the new piece's own stats (to check that everything worn can still be worn with it on)
        const piece = { ...(c.base || {}) }; piece[K] = num(piece[K]) + v.g * hubUnit(stat); if (scStat) piece[scStat] = num(piece[scStat]) + fill;
        for (const [k, x] of Object.entries(worn?.stats || {})) delta[k] = num(delta[k]) - x;
        const alive = sc ? (1 - (1 - sc.success) * num(sc.destroyOnFail)) ** v.s : 1;   // the chance the piece survives filling its slots
        const gone = damageOf(model, totals, slot, Object.fromEntries(Object.entries(worn?.stats || {}).map(([k, x]) => [k, -num(x)])), worn?.removed);
        const dmg = alive * damageOf(model, totals, slot, delta, worn?.removed) + (1 - alive) * gone;
        const want = { stat, value: Math.round((num(c.base?.[stat === "critDamage" ? "critDmg" : stat]) / hubUnit(stat) + v.g) * 100) / 100, slots: v.s };   // to find the listings of exactly this state
        const name = `${c.name}, ${stat} ${v.g} (${v.kind})${sc && v.s ? ` + ${v.s}× ${sc.label}` : ""}`;
        out.push({ slot, kind: v.s === book.slots ? "replace" : "pre-scrolled", what: name, stat, damage: dmg, cost: v.price + fillCost - num(worn?.resale), hubId: c.hubId, want, piece, req: c.req, note: `buy ${Math.round(v.price).toLocaleString("en-US")}, ${v.asks} asks / ${v.sold} sold` });
        if (v.askMin != null && v.soldMedian != null && v.sold >= 3 && v.askMin < v.soldMedian * 0.85)
          out.push({ slot, kind: "bargain", what: `${name}, listed at ${Math.round(v.askMin).toLocaleString("en-US")}`, stat, damage: dmg, cost: v.askMin + fillCost - num(worn?.resale), hubId: c.hubId, want, piece, req: c.req, discount: 1 - v.askMin / v.soldMedian, note: `sold median ${Math.round(v.soldMedian).toLocaleString("en-US")} (${v.sold} sales)` });
      }
    }
  }
  return out.map((w) => ({ ...w, slotsLeft: worn?.slotsLeft ?? null, perM: w.cost > 0 ? (w.damage / w.cost) * 1e6 : w.damage > 0 ? Infinity : null }));
}

/** Spend a budget on the ways with the most damage per meso: at most one replace/bargain per slot, scrolls only on a slot not replaced. */
// fits(picks): optional check that the picks taken together still let every worn piece be worn (stat requirements).
export function fillBudget(ways, budget, fits = null) {
  const clash = (a, b) => (a === "overall" && (b === "top" || b === "bottom")) || (b === "overall" && (a === "top" || a === "bottom"));
  const pick = [], taken = new Set(), scrolled = new Set(), used = {};
  let left = budget, damage = 0;
  for (const w of [...ways].filter((x) => x.damage > 0 && x.perM != null).sort((a, b) => b.perM - a.perM || b.damage - a.damage)) {   /* same value per meso: the bigger step (all slots) first */
    if (w.cost > left) continue;
    if (pick.some((p) => clash(p.slot, w.slot))) continue;
    if (!w.kind.startsWith("scroll") && (taken.has(w.slot) || scrolled.has(w.slot))) continue;
    if (w.kind.startsWith("scroll") && taken.has(w.slot)) continue;
    if (w.kind.startsWith("scroll") && w.slotsLeft != null && (used[w.slot] || 0) + (w.uses || 1) > w.slotsLeft) continue;   /* no more scrolls than slots left */
    if (fits && w.piece && !fits([...pick, w])) continue;
    pick.push(w); left -= Math.max(0, w.cost); damage += w.damage;
    if (w.kind.startsWith("scroll")) { scrolled.add(w.slot); used[w.slot] = (used[w.slot] || 0) + (w.uses || 1); } else taken.add(w.slot);
  }
  return { pick, spent: budget - left, left, damage };
}

export { damageModel, resaleOf };
