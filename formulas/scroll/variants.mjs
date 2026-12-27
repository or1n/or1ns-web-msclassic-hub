// Stat variants of clean equips and what each one is worth to buy, scroll and resell. Pure functions (no I/O).
//
// A clean equip (no slot used yet) rolls its stats a few points around the item's base stat. Which deltas exist and how often is
// NOT assumed here: it is read from the clean items the market really showed (asks and sales). Base stats come from the item data the
// hub holds (cozy.markets first, meowdb.com to fill gaps). Scroll odds, gains and prices come from the scroll set the apps already build
// (scrolls-catalog.mjs), so chaos and 10% scrolls are judged on their real prices, never ruled out by hand.
import { makeSolver, quantile } from "./engine.mjs";

// meowdb.com item-page stat names -> the hub's stat keys (only stats that map one to one)
export const MEOWDB_KEYS = { w_atk: "watk", m_atk: "matk", upgrade_slots: "slots", str: "str", dex: "dex", int: "int", luk: "luk", acc: "acc", avoid: "avoid", speed: "speed", jump: "jump", w_def: "wdef", m_def: "mdef", hp: "hp", mp: "mp" };

/** Base stats of one item: cozy.markets values, with meowdb.com filling the stats cozy does not give. { stats, source: { stat: site } } */
export function mergeBase(cozy = {}, meow = {}) {
  const stats = {}, source = {};
  for (const [k, v] of Object.entries(meow)) { const key = MEOWDB_KEYS[k]; if (key && Number.isFinite(v)) { stats[key] = v; source[key] = "meowdb.com"; } }
  for (const [k, v] of Object.entries(cozy)) if (Number.isFinite(v)) { stats[k] = v; source[k] = "cozy.markets"; }
  return { stats, source };
}

/** One stats object from any source: flat { watk, slots } (cozy) or { st: { watk }, sl } (meso.watch hover). */
export function normStats(raw) {
  if (!raw || typeof raw !== "object") return {};
  if (raw.st && typeof raw.st === "object") return { ...raw.st, ...(Number.isFinite(raw.sl) ? { slots: raw.sl } : {}) };
  return raw;
}

export const variantLabel = (delta) => (delta < 0 ? "below average" : delta > 0 ? "above average" : "base");

/**
 * Group clean observations by how far the stat sits from the base.
 * obs: [{ price, stats, kind: "ask" | "sold", at }]. Only items with every base slot left count (never scrolled).
 * Returns { base, slots, range: { min, max } (deltas the market showed), variants: [{ delta, g, label, asks, sold, ask, askMin, soldMedian, price }] }.
 */
export function variantBook(obs, { base, stat, slots, askQ = 0.25 }) {
  const b = base?.[stat] ?? 0, groups = new Map(), states = new Map();
  const summary = (v) => {
    const ask = v.asks.length ? quantile(v.asks, askQ) : null, soldMedian = v.sold.length ? quantile(v.sold, 0.5) : null;
    return { asks: v.asks.length, sold: v.sold.length, ask, askMin: v.asks.length ? Math.min(...v.asks) : null, soldMedian, price: ask ?? soldMedian };
  };
  for (const o of obs) {
    const st = normStats(o.stats), s = st.slots;
    // a stat the base item does not have (W.ATK on gloves) is simply absent on a clean one: that is 0, not unknown
    const g = Number.isFinite(st[stat]) ? st[stat] : b === 0 && Number.isFinite(s) ? 0 : undefined;
    if (!Number.isFinite(g) || !(o.price > 0) || !Number.isFinite(s) || s > slots) continue;
    const map = s === slots ? groups : states, k = s === slots ? g - b : `${s}|${g}`;
    if (!map.has(k)) map.set(k, { s, g, asks: [], sold: [] });
    map.get(k)[o.kind === "sold" ? "sold" : "asks"].push(o.price);
  }
  // Which clean rolls are real: only stats the base item has roll, and rolls spread out from the base without gaps. A "clean" item
  // far from the rest (crit 7 on a crit 2 glove with nothing at 3-6) is a listing whose slot count was read wrong: it is left out.
  const ok = new Set([0]);
  if (b !== 0) { for (let d = 1; groups.has(d); d++) ok.add(d); for (let d = -1; groups.has(d); d--) ok.add(d); }
  const all = [...groups.entries()].sort((x, y) => x[0] - y[0]);
  const variants = all.filter(([d]) => ok.has(d)).map(([d, v]) => ({ delta: d, g: v.g, label: variantLabel(d), ...summary(v) }));
  const doubtful = all.filter(([d]) => !ok.has(d)).map(([d, v]) => ({ delta: d, g: v.g, n: v.asks.length + v.sold.length }));
  // partly and fully scrolled states (fewer slots left): each one is a place to start from too
  const scrolled = [...states.values()].map((v) => ({ s: v.s, g: v.g, used: slots - v.s, label: v.s === 0 ? "fully scrolled" : "partly scrolled", ...summary(v) })).sort((x, y) => y.s - x.s || x.g - y.g);
  const ds = variants.map((v) => v.delta);
  return { base: b, slots, range: ds.length ? { min: Math.min(...ds), max: Math.max(...ds) } : null, variants, doubtful, scrolled };
}

/** Expected stat added when following the solver's plan from (s, g), counting failed scrolls and lost items. */
function expectedGain(rec, s, g, destroy, memo = new Map()) {
  const k = `${s}|${g}`; if (memo.has(k)) return memo.get(k);
  const st = rec(s, g); let e = 0;
  if (st.action === "scroll") {
    const sc = st.scroll, d = sc.destroyOnFail ?? destroy;
    e = sc.success * (sc.gain + expectedGain(rec, s - 1, g + sc.gain, destroy, memo)) + (1 - sc.success) * (1 - d) * expectedGain(rec, s - 1, g, destroy, memo);
  }
  memo.set(k, e); return e;
}

/**
 * For each clean variant: buy it, then the best scroll plan (sell whenever that pays more), and every first-slot choice.
 * scrolls: usable scroll set [{ id, label, success, gain, price, destroyOnFail }]. market: buildMarket(...) of the item.
 * Returns rows: { ...variant, buy, value (expected sale after the plan), profit, roi, firstScroll, gain (expected stat added),
 *   firsts: [{ scroll, value, profit }] (forcing that scroll on slot 1, then the best plan: failed slots resold or scrolled on) }.
 */
export function variantRoutes({ book, scrolls, market, destroy = 0, rows = book.variants }) {
  const rec = makeSolver({ scrolls, market, destroy });
  return rows.map((v) => {
    const s = v.s ?? book.slots;
    const buy = v.price;
    const top = rec(s, v.g);
    const firsts = scrolls.filter((sc) => sc.price >= 0 && s > 0).map((sc) => {
      const d = sc.destroyOnFail ?? destroy, ok = rec(s - 1, v.g + sc.gain).value, bad = rec(s - 1, v.g).value;
      const val = -sc.price + sc.success * ok + (1 - sc.success) * (1 - d) * bad;
      return { scroll: sc.label, id: sc.id, value: val, profit: buy == null ? null : val - buy };
    }).sort((a, b) => b.value - a.value);
    const value = Number.isFinite(top.value) ? top.value : null;
    return { ...v, buy, value, profit: buy != null && value != null ? value - buy : null, roi: buy > 0 && value != null ? (value - buy) / buy : null,
      firstScroll: top.action === "scroll" ? top.scroll.label : top.action, gain: expectedGain(rec, s, v.g, destroy), firsts };
  });
}

/**
 * Cross-reference asks with sales per state: where at least `minSold` copies with these exact slots and stat SOLD, their median is what
 * a resale pays; elsewhere the ask-based price stands. One item-wide sold/ask ratio would be skewed by whichever states are listed most.
 * sold: [{ price, slots, stats }].
 */
/** @param {any} market @param {any} sold @param {{ stat?: string, minSold?: number }} [o] */
export function soldAwareMarket(market, sold, { stat, minSold = 3 } = {}) {
  const by = new Map();
  for (const o of sold) { const st = normStats(o.stats), g = st[stat], s = o.slots ?? st.slots; if (!Number.isFinite(g) || !Number.isFinite(s) || !(o.price > 0)) continue; const k = `${s}|${g}`; (by.get(k) || by.set(k, []).get(k)).push(o.price); }
  const soldAt = new Map([...by].filter(([, a]) => a.length >= minSold).map(([k, a]) => [k, { value: quantile(a, 0.5) * (1 - (market.fee || 0)), n: a.length }]));
  return { ...market, soldAt, price: (s, g) => { const x = soldAt.get(`${s}|${g}`); return x ? { value: x.value, conf: "sold", n: x.n } : market.price(s, g); } };
}
