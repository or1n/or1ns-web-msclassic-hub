// Scroll Lab maths on the hub (ROADMAP B9). The page sends its filters and the scroll list; the hub loads the listings itself, runs the same
// engine modules the page used to import (formulas/scroll/*.mjs, formulas/market-model.mjs) and returns ranked, declared-field rows.
// Pure functions of plain data (no DB, no network): the routes and the worker load the data and call runScroll(op, input).
import { optionTable, cleanListings, withStat, withinMinutes, policyTable, routeTable, strictMarket, buildMarket, merchRank, buildCost, cheapestAtLeast, startsFromListings, conditionOf, quantile, settings as engineSettings } from "../formulas/scroll/engine.mjs";
import { hotWays, HOT_MODES, priceForSlots } from "../formulas/scroll/hot.mjs";
import { allocate } from "../formulas/scroll/risk.mjs";
import { tradeRow, priceGaps, byCondition, selfVsBuy } from "../formulas/scroll/merch.mjs";
import * as MODEL from "../formulas/market-model.mjs";
import { freshOnly, preferFresh } from "../../../../shared/js/fresh-listings.mjs";

export const LIMITS = { listings: 6000, scrolls: 120, rows: 300, items: 400, targets: 120, peers: 60, risk: 60, tables: 12 };
const LISTING_FIELDS = ["price", "slots", "stock", "listed_at", "vs_fm", "channel", "room", "shop", "shop_title", "map_name", "was", "stats", "sig", "assumed"];
const pickListing = (l) => (l ? Object.fromEntries(LISTING_FIELDS.filter((k) => l[k] !== undefined).map((k) => [k, l[k]])) : null);
const SCROLL_FIELDS = ["id", "label", "tier", "success", "gain", "price", "destroyOnFail", "stat", "book", "bookShort"];
const slotsOf = (l) => l.slots ?? l.stats?.slots;
const finite = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
/** A table with the one non-JSON number (Infinity tries) replaced. */
const wireTable = (t) => (t ? { ...t, attempts: Number.isFinite(t.attempts) ? t.attempts : null } : null);
const safeRoute = (built) => { try { return wireTable(routeTable(built)); } catch { return null; } };
const nameOf = (s0, g0) => `${s0}|${g0}`;

/**
 * @typedef {{ stat: string, maxSlots: number, sellQ: number, fee: number, low: number, high: number, destroy: number, riskTol: number,
 *   capital: number, ageMinutes: number, sellFactor: number, base: number, npc: number, target?: number | null }} Settings
 * Percent fields (sellQ, fee, low, high, destroy, riskTol) arrive as the page shows them (25 = 25 %).
 */

/** Listings -> clean listings -> market -> strict market: the chain every view starts from. */
export function prepare(listings, st, scrolls) {
  engineSettings.riskTol = finite(st.riskTol) / 100;
  const w = withStat(listings, st.stat, finite(st.base));
  const clean = cleanListings(w.rows, { stat: st.stat, low: st.low / 100, high: st.high / 100 });
  const market = buildMarket(clean.kept, { stat: st.stat, maxSlots: st.maxSlots, sellQuantile: st.sellQ / 100, fee: st.fee / 100, sellFactor: st.sellFactor ?? 1 });
  const priced = priceForSlots(scrolls, st.maxSlots, MODEL);
  const strict = strictMarket(market, { npc: finite(st.npc), scrolls: priced });
  return { unread: w.filled, clean, market, strict, scrolls: priced };
}

/** Where a route to target t may start: states with 3+ listings, else any. The route and the variant comparison use the same set. */
const startPool = (starts, t) => { const below = starts.filter((x) => x.g < t), solid = below.filter((x) => x.n >= 3); return solid.length ? solid : below; };

/** The item page in one answer: market overview, the cheapest route to a target, every target, the merching list, the market cells. */
export function runLab({ listings, st, scrolls, now = Date.now() }) {
  const { unread, clean, market: m, strict, scrolls: priced } = prepare(listings, st, scrolls);
  scrolls = priced;
  const kept = clean.kept, unit = 1, destroy = st.destroy / 100;
  const stat = st.stat;
  // overview
  const vals = kept.map((l) => l.stats?.[stat]).filter(Number.isFinite).sort((a, b) => a - b);
  const cleanOnes = kept.filter((l) => slotsOf(l) === st.maxSlots);
  const cleanVals = cleanOnes.map((l) => l.stats?.[stat]).filter(Number.isFinite).sort((a, b) => a - b);
  const counts = {};
  for (const l of kept) { if (!Number.isFinite(l.stats?.[stat])) continue; const k = conditionOf(l, cleanOnes, { stat, maxSlots: st.maxSlots }).kind; counts[k] = (counts[k] || 0) + 1; }
  const ladderRows = [...new Set(cleanVals)].map((g) => { const p = cleanOnes.filter((l) => l.stats?.[stat] === g).map((l) => l.price); return { g, n: p.length, min: Math.min(...p), med: quantile(p, 0.5) }; });
  const overview = {
    clean: { n: cleanVals.length, lo: cleanVals[0] ?? null, hi: cleanVals.at(-1) ?? null, median: cleanVals.length ? quantile(cleanVals, 0.5) : null, p10: cleanVals.length ? quantile(cleanVals, 0.1) : null, p90: cleanVals.length ? quantile(cleanVals, 0.9) : null },
    all: { n: vals.length, lo: vals[0] ?? null, hi: vals.at(-1) ?? null }, counts, ladder: ladderRows, conditions: byCondition(kept, { stat, maxSlots: st.maxSlots }),
  };
  // route to a target
  const gs = m.cells.map((c) => c.g), top = gs.length ? Math.max(...gs) : 0, lo = gs.length ? Math.min(...gs) : 0;
  const target = st.target ?? Math.min(top, lo + 4 * unit);
  const buyable = preferFresh(kept, { key: (l) => slotsOf(l) + "|" + l.stats?.[stat], now });
  const allStarts = startsFromListings(buyable, { stat });
  const one = (t) => ({ target: t, built: buildCost({ starts: startPool(allStarts, t), scrolls, market: strict, target: t, unit, destroy }), finished: cheapestAtLeast(freshOnly(kept, 60, now), { stat, target: t }) || cheapestAtLeast(kept, { stat, target: t }) });
  const cur = one(target);
  const builtOut = (b) => (b ? { cost: b.cost, start: b.start, cheapestNow: b.cheapestNow ? { s: b.cheapestNow.s, g: b.cheapestNow.g, cost: b.cheapestNow.cost } : null, limited: !!b.limited, table: safeRoute(b) } : null);
  const cleanCells = m.cells.filter((c) => c.s === st.maxSlots);
  const route = { target, built: builtOut(cur.built), finished: pickListing(cur.finished), finishedFresh: cur.finished ? freshOnly([cur.finished], 60, now).length > 0 : false,
    maxGain: scrolls.length ? Math.max(...scrolls.map((x) => x.gain)) * st.maxSlots : 0, cleanLo: cleanCells.length ? Math.min(...cleanCells.map((c) => c.g)) : null, cleanHi: cleanCells.length ? Math.max(...cleanCells.map((c) => c.g)) : null };
  // every target
  const targets = [...new Set(m.cells.map((c) => c.g))].sort((a, b) => a - b).filter((g) => g > lo).slice(0, LIMITS.targets);
  // what the finished item sells for: the states the route really ends in (slots left included), from the strict market; never a guess
  const sellOf = (rt, t) => {
    const done = (rt?.rows || []).filter((x) => x.kind === "done" && x.p > 0), total = done.reduce((a, x) => a + x.p, 0);
    const at = (s, g) => strict.price(s, g).value ?? strict.price(0, t).value;
    if (!total) return at(0, t) ?? null;
    const vals = done.map((x) => at(x.s, x.g));
    return vals.some((v) => v == null) ? null : done.reduce((a, x, i) => a + x.p * vals[i], 0) / total;
  };
  const ladder = targets.map((t) => {
    const r = one(t);
    const rt = r.built ? safeRoute(r.built) : null, sell = sellOf(rt, t);
    const startCell = r.built ? m.cells.find((c) => c.s === r.built.start.s && c.g === r.built.start.g) : null;
    return { target: t, scroll: r.built?.cost ?? null, finished: r.finished?.price ?? null, best: r.built && r.finished ? (r.built.cost < r.finished.price ? "scroll" : "buy finished") : r.built ? "scroll" : r.finished ? "buy finished" : "—", saving: r.built && r.finished ? r.finished.price - r.built.cost : null,
      sell, margin: sell != null && r.built ? sell - r.built.cost : null, marginPct: sell != null && r.built && r.built.cost > 0 ? (sell - r.built.cost) / r.built.cost : null, chance: rt ? rt.done : null, capital: r.built ? r.built.start.price + (rt?.spend ?? 0) : null, startN: startCell?.n ?? null };
  });
  // merching
  const fresh = freshOnly(kept, Math.max(1, Math.min(60, st.ageMinutes || 60)), now);
  const ranked = merchRank({ listings: fresh, scrolls, market: strict, stat, unit, destroy, capital: st.capital || Infinity }).slice(0, LIMITS.rows);
  const merch = ranked.map((r) => {
    const c = m.cells.find((x) => x.s === r.s && x.g === r.g);
    const l = kept.find((x) => x.price === r.price && slotsOf(x) === r.s && x.stats?.[stat] === r.g && (x.listed_at ?? null) === (r.listed_at ?? null)) || {};
    return { ...r, kind: conditionOf({ slots: r.s, stats: { [stat]: r.g } }, cleanOnes, { stat, maxSlots: st.maxSlots }).kind, vsMedian: c?.median ? r.price / c.median : null, ...pickListing({ ...l, price: undefined, slots: undefined, stock: undefined, listed_at: undefined, vs_fm: undefined, assumed: undefined }), slotsLeft: l.slots ?? l.stats?.slots ?? null, stats: l.stats ?? {} };
  });
  const merchRows = merch.map((r, i) => (i < LIMITS.risk ? { ...r, trade: tradeRow({ price: r.price, s: r.s, g: r.g, scrolls, market: strict, destroy, sellQ: st.sellQ / 100, cal: st.cal ?? null }) } : r));
  const gaps = priceGaps(kept, { stat, maxSlots: st.maxSlots, limit: 30, from: freshOnly(kept, 1440, now) });
  return {
    unread, gaps, kept: kept.slice(0, LIMITS.listings).map(pickListing), removed: clean.removed.map((x) => ({ price: x.price, usual: x.usual })), cells: m.cells, overview, route, ladder, merch: merchRows,
  };
}

/** The step table of one listing's plan (the "Steps" button). */
export function runPolicy({ listings, st, scrolls, s, g, price }) {
  const { strict, scrolls: priced } = prepare(listings, st, scrolls);
  return { table: policyTable({ s, g, scrolls: priced, market: strict, unit: 1, destroy: st.destroy / 100, price }) };
}

/** Every option at one state ("Every option at one state"). */
export function runOptions({ listings, st, scrolls, s, g }) {
  const { strict, scrolls: priced } = prepare(listings, st, scrolls);
  return { rows: optionTable({ s, g, scrolls: priced, market: strict, unit: 1, destroy: st.destroy / 100 }) };
}

/**
 * The same route for every variant of a slot. peers: [{ id, name, icon_url, listings, base: { slots, [stat], npc_price }, sellFactor }].
 */
export function runCompare({ peers, st, scrolls, target, targets, now = Date.now() }) {
  const rows = [];
  const goals = (targets?.length ? targets : [target]).slice(0, LIMITS.tables);
  for (const p of peers) {
    let prep = null;
    try {
      const slots = Number(p.base?.slots) || st.maxSlots, base = Number(p.base?.[st.stat]) || 0, npc = Number(p.base?.npc_price) || 0;
      prep = prepare(p.listings, { ...st, maxSlots: slots, base, npc, sellFactor: p.sellFactor ?? 1 }, scrolls);
    } catch { /* no usable listings: a row of dashes below */ }
    for (const t of goals) {
      if (!prep) { rows.push({ id: p.id, name: p.name, icon: p.icon_url ?? null, target: t, route: null, finished: null, listings: 0 }); continue; }
      try {
        const kept = prep.clean.kept;
        const buyable = preferFresh(kept, { key: (l) => slotsOf(l) + "|" + l.stats?.[st.stat], now });
        const pool = startPool(startsFromListings(buyable, { stat: st.stat }), t);
        const built = pool.length ? buildCost({ starts: pool, scrolls: prep.scrolls, market: prep.strict, target: t, unit: 1, destroy: st.destroy / 100 }) : null;
        const fin = cheapestAtLeast(freshOnly(kept, 60, now), { stat: st.stat, target: t }) || cheapestAtLeast(kept, { stat: st.stat, target: t });
        const rt = built ? safeRoute(built) : null;
        const steps = [];
        for (let i = 0, n = 0; rt && n < 12 && rt.rows[i]?.kind === "scroll"; n++) { steps.push(rt.rows[i].scroll.label || rt.rows[i].scroll.tier); i = rt.rows[i].ok; }
        rows.push({ id: p.id, name: p.name, icon: p.icon_url ?? null, target: t, route: built?.cost ?? null, start: built?.start?.price ?? null, finished: fin?.price ?? null, listings: kept.length,
          chance: rt?.done ?? null, capital: built ? built.start.price + (rt?.spend ?? 0) : null, steps, ...selfVsBuy({ makeCost: built?.cost ?? null, finished: fin?.price ?? null }) });
      } catch { rows.push({ id: p.id, name: p.name, icon: p.icon_url ?? null, target: t, route: null, finished: null, listings: 0 }); }
    }
  }
  return { rows };
}

const WAY_DROP = new Set(["outs", "score"]);
/**
 * Hot: the best ways over every scanned item. sets: as hotWays takes them (item, listings, maxSlots, base, scrollsByStat, cal).
 * opt: { fee, sellQ, low, high, capital, mode, minP, minRoi, reactionMin, survival } (fractions, as hotWays takes them).
 * filter: { hidden: {id: true}, chars: [{ job, level }], showAll, tier, sort, gender } applied after the search, as the page did.
 */
export function runHot({ sets, opt, filter: f0 = {}, now = Date.now() }) {
  /** @type {any} */ const filter = f0;
  engineSettings.riskTol = finite(opt.riskTol);
  const o = { ...opt, capital: Number.isFinite(opt.capital) && opt.capital > 0 ? opt.capital : Infinity, top: 20, now, model: MODEL };
  /** @type {any[] & { funnel?: any }} */ let ways = hotWays(sets, o);
  const funnel = ways.funnel || null;
  ways = ways.filter((w) => w.kind !== "flip" && genderOk(genderOf(w.item?.game_id), filter.gender) && !filter.hidden?.[w.item?.id] && !filter.hiddenCats?.includes(w.item?.category));
  let hiddenByChars = 0;
  const act = (filter.chars || []).filter((c) => c);
  if (act.length && !filter.showAll) { const keep = ways.filter((w) => act.some((c) => canWear(w.item, c))); hiddenByChars = ways.length - keep.length; ways = keep; }
  const tier = filter.tier || "all", srt = filter.sort || "profit";
  let k = ways; if (tier !== "all") k = k.filter((w) => w.tier === tier);
  const key = { profit: (w) => w.profit, roi: (w) => w.roi, wins: (w) => w.stats?.pProfit ?? 0, trust: (w) => w.robust ?? -Infinity, cost: (w) => -w.invested }[srt] || ((w) => w.profit);
  ways = [...k].sort((a, b) => key(b) - key(a));
  const older = ways.length ? [] : hotWays(sets, { ...o, mode: "all", freshMinutes: 1e9 });
  const times = sets.flatMap((x) => x.listings.map((l) => Date.parse(l.listed_at || 0))).filter(Boolean);
  const win = (HOT_MODES[o.mode] || HOT_MODES.all).minutes;
  const info = { stale: older.length, newest: times.length ? new Date(Math.max(...times)).toISOString() : null, fresh: sets.reduce((n, x) => n + freshOnly(x.listings, win, now).length, 0), win };
  let plan = null;
  if (opt.capital > 0 && ways.length) {
    const p = allocate(ways.map((w, i) => ({ key: i, invested: w.invested, stats: w.stats, tier: w.tier, stock: w.listing?.stock || 1 })), opt.capital, { maxShare: 0.4 });
    plan = { put: p.put, ev: p.ev, sd: p.sd, pAllProfit: p.pAllProfit, picks: p.picks.map((q) => ({ way: q.way.key, units: q.units, put: q.put })) };
  }
  const slim = ways.map((w) => Object.fromEntries(Object.entries(w).filter(([k2]) => !WAY_DROP.has(k2)).map(([k2, v]) => [k2, k2 === "listing" ? pickListing(v) : v])));
  return { ways: slim, funnel, info, hiddenByChars, plan };
}

// Gender and class rules (the page's own, so a filter on the server equals the one that was in the page).
const MALE = new Set([1040, 1050, 1060]), FEMALE = new Set([1041, 1051, 1061]);
const genderOf = (gameId) => { const p = Math.floor(Number(gameId) / 1000); return MALE.has(p) ? "male" : FEMALE.has(p) ? "female" : null; };
const genderOk = (pieceGender, want = "male") => want === "any" || !pieceGender || pieceGender === want;
const JOBWORD = { warrior: "warrior", mage: "mage", magician: "mage", bowman: "bowman", archer: "bowman", thief: "thief" };
export function canWear(item, c) {
  if (!item || !c) return true;
  const ij = String(item.job ?? "").toLowerCase(), cj = JOBWORD[String(c.job).toLowerCase()] || String(c.job).toLowerCase();
  const jobOk = !ij || ij === "any" || ij === "all" || ij.includes(cj) || cj === "any";
  const lvOk = item.level == null || !(Number(c.level) > 0) || Number(item.level) <= Number(c.level);
  return jobOk && lvOk;
}

export const OPS = { lab: runLab, policy: runPolicy, options: runOptions, compare: runCompare, hot: runHot };
/** @param {keyof typeof OPS} op @param {any} input */
export function runScroll(op, input) {
  const fn = OPS[op];
  if (!fn) throw Object.assign(new Error("unknown scroll op"), { status: 400 });
  return fn(input);
}
export { HOT_MODES, SCROLL_FIELDS, nameOf, withinMinutes };
