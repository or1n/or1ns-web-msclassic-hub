// Which scrolls were used on equips, worked out from the stats of equips that SOLD (cozy.markets sales carry the item's stats).
//
// For one sold equip: slots used = the item's base slots - the slots it has left. A stat the base item does not have at all (base 0,
// such as W.ATT on gloves or DEX on a hat) can only come from scrolls, so its value is the exact gain. That gain over the used slots is
// split into the most likely mix of scroll tiers (Lesser 100% +1, Intermediate 60% +2, Greater 10% +3: the hub's SCROLL_TIERS), the
// rest of the used slots being failed scrolls. Stats the base item already has (it rolls a few points either way) are left out,
// so nothing is guessed from noise.
//
// Summed over every sale this says which scrolls people really use, item by item and per scroll: one more reason a scroll is scarce
// even when many were listed (a used scroll is gone).
import { SCROLL_TIERS } from "../formulas/game-formulas.mjs";
import { statKey } from "./db.mjs";

const STAT_WORD = { watk: "Attack", matk: "Magic Attack", str: "STR", dex: "DEX", int: "INT", luk: "LUK", acc: "Accuracy", avoid: "Avoidability",
  wdef: "DEF", mdef: "Magic DEF", hp: "HP", mp: "MP", speed: "Speed", jump: "Jump", critDamage: "Crit. Damage", critRate: "Crit. Rate" };
const PREFIX = { Top: "Topwear", Bottom: "Bottomwear", Overall: "Overall Armor" };
const TIERS = Object.entries(SCROLL_TIERS).filter(([t]) => t !== "chaos").map(([tier, v]) => ({ tier: tier[0].toUpperCase() + tier.slice(1), p: v.p, gain: v.gain }));

/** Most likely tiers for `gain` points in at most `used` slots: [{ tier, n }] plus failed; null when no mix fits. */
export function splitGain(gain, used) {
  let best = null;
  const [L, I, G] = TIERS;   // lesser, intermediate, greater
  for (let c = 0; c * G.gain <= gain; c++) for (let b = 0; b * I.gain + c * G.gain <= gain; b++) {
    const rest = gain - b * I.gain - c * G.gain; if (rest % L.gain) continue;
    const a = rest / L.gain, ok = a + b + c, f = used - ok; if (f < 0) continue;
    // chance of this outcome: each success at its rate, each failure most likely a 10% scroll that missed (0.9)
    const like = L.p ** a * I.p ** b * G.p ** c * 0.9 ** f;
    if (!best || like > best.like) best = { like, mix: [{ tier: L.tier, n: a }, { tier: I.tier, n: b }, { tier: G.tier, n: c }].filter((x) => x.n), failed: f };
  }
  return best;
}

export function scrollUsage(db, { limit = 4000 } = {}) {
  const base = new Map();
  for (const r of db.prepare("SELECT name_key, stat, value FROM item_stats WHERE source = 'cozy.markets'").all()) {
    const m = base.get(r.name_key) || {}; m[r.stat] = r.value; base.set(r.name_key, m);
  }
  const rows = db.prepare(`SELECT s.item_id, s.price, s.sold_at, s.stats_json, i.name, i.site_sub FROM sales s JOIN items i ON i.id = s.item_id
    WHERE s.stats_json IS NOT NULL AND s.stats_json != '{}' ORDER BY s.sold_at DESC LIMIT ?`).all(limit);
  const items = new Map(), scrolls = new Map();
  for (const r of rows) {
    const b = base.get(statKey(db, r.name, r.item_id)); let st; try { st = JSON.parse(r.stats_json); } catch { continue; }
    if (!b || !Number.isFinite(b.slots) || !Number.isFinite(st.slots)) continue;
    const used = b.slots - st.slots; if (used < 0) continue;
    const it = items.get(r.item_id) || { item_id: r.item_id, name: r.name, base_slots: b.slots, sales: 0, used_sum: 0, clean: 0, scrolls: {} };
    it.sales++; it.used_sum += used; if (!used) it.clean++;
    const prefix = PREFIX[r.site_sub] || r.site_sub || "";
    for (const [k, v] of Object.entries(st)) {
      if (k === "slots" || !STAT_WORD[k] || !(v > 0) || (b[k] ?? 0) !== 0) continue;   // only stats the base item never has
      const split = splitGain(v, used); if (!split) continue;
      for (const m of split.mix) {
        const name = `${prefix} ${STAT_WORD[k]} Scroll: ${m.tier}`;
        it.scrolls[name] = (it.scrolls[name] || 0) + m.n;
        const s = scrolls.get(name) || { scroll: name, used: 0, items: new Set() }; s.used += m.n; s.items.add(r.name); scrolls.set(name, s);
      }
    }
    items.set(r.item_id, it);
  }
  return {
    sales_read: rows.length,
    items: [...items.values()].map((x) => ({ ...x, avg_used: Math.round(x.used_sum / x.sales * 10) / 10, clean_share: Math.round(x.clean / x.sales * 100) / 100 })).sort((a, b) => b.sales - a.sales),
    scrolls: [...scrolls.values()].map((s) => ({ scroll: s.scroll, used: s.used, on_items: s.items.size })).sort((a, b) => b.used - a.used),
  };
}
