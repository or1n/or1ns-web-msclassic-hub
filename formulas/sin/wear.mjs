// "Can this character wear this piece?" for the Sin Builder: level, class, gender and the STR / DEX / LUK / INT every worn piece asks for.
// Pure: the planner search (hub/lib/sin-plan.mjs) and the page's own pickers use this one copy.
import { computeBuild, itemById } from "./build.mjs";

/**
 * @param {any} kb the knowledge base
 * @param {{ char: any, pieceJob?: string, gender?: string }} o char: the character as the page sees it (level, baseInt ...); gender: "male" | "female" | "any"
 * @returns {(it: any, slot: string, st?: any) => boolean}
 */
export function makeCanWear(kb, { char, pieceJob = "usable", gender = "male" }, defaultState = {}) {
  const c = char;
  const cache = new WeakMap();    // totals of one state (the planner asks about hundreds of pieces for the same state)
  const totalsOf = (st) => { let t = cache.get(st); if (!t) { const b = computeBuild(kb, st); t = { str: b.str, dex: b.dex, luk: b.luk, int: c.baseInt + b.gear.int }; cache.set(st, t); } return t; };
  const genderOk = (g) => gender === "any" || !g || g === gender;
  return (it, slot, st = defaultState) => {
    if (it.level != null && it.level > c.level) return false;
    // class: gear for your own class or for any class (a hat, a work glove); never another class's (a Warrior's gloves)
    { const j = String(it.job ?? "").toLowerCase(), pj = pieceJob || "usable"; if (j && pj !== "all") { const mine = String(kb.character.job || "Thief").toLowerCase(), ok = pj === "usable" ? (j === "any" || j === "all" || j.includes(mine)) : (j === "any" || j.includes(String(pj).toLowerCase())); if (!ok) return false; } }
    if (!genderOk(it.gender)) return false;          // a female-only top is never suggested to a male character
    const totals = totalsOf(st), eq = st.equips || {};
    const baseOf = (sl, k) => { const w = itemById(kb, eq[sl]?.item); return eq[sl]?.item ? (eq[sl].override?.base?.[k] ?? w?.base?.[k] ?? 0) : 0; };
    // pieces that come off when this one goes on: an overall replaces top and bottom, a top or bottom replaces the overall
    const off = slot === "overall" ? ["top", "bottom"] : slot === "top" || slot === "bottom" ? ["overall"] : [];
    const t = Object.fromEntries(Object.keys(totals).map((k) => [k, totals[k] - baseOf(slot, k) - off.reduce((a, o) => a + baseOf(o, k), 0)]));   // gear without this slot and what it replaces
    const need = it.req || {};
    for (const k of ["str", "dex", "luk", "int"]) if ((need[k] || 0) > t[k]) return false;
    const after = Object.fromEntries(Object.keys(t).map((k) => [k, t[k] + (it.base?.[k] || 0)]));
    for (const [sl, e] of Object.entries(eq)) { if (sl === slot || off.includes(sl)) continue; const w = itemById(kb, e.item); const r = w?.req || {}; for (const k of ["str", "dex", "luk", "int"]) if ((r[k] || 0) > after[k] - baseOf(sl, k)) return false; }
    return true;
  };
}
