// Scroll Lab maths: what an item is worth after each scroll, and the best way to buy, scroll and resell it.
// Pure functions (no DOM, no network). Prices come from listings the hub saved; scroll odds come from the knowledge file.
//
// Model (assumptions, each one a parameter you can change):
//  - an item has a state (s, g): s = upgrade slots left, g = the stat total (W.ATK ...) it has now.
//  - a scroll costs its price, always uses one slot, and adds `gain` to g with chance `success`.
//  - a failed scroll leaves the item (fewer slots, same stat) unless `destroy` > 0 (chance the item is lost, default 0).
//  - you can sell an item in state (s, g) for market(s, g): a low quantile of the listings with that state.
//  - fees and taxes of the market are `fee` (fraction of the sale price, default 0: not verified).

export function quantile(values, q) {
  const a = [...values].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

/**
 * A price table from listings. listings: [{ price, slots (left), stats: { watk: 34, ... }, stock }].
 * Returns cells and a lookup market.price(s, g) with a confidence label.
 */
// sellFactor: what a typical SALE pays as a share of the typical ASK (measured from the hub's sales, see formulas/market-model.mjs); 1 = take the asks as they are.
export function buildMarket(listings, { stat = "watk", maxSlots = 7, sellQuantile = 0.25, minPrice = 1, npc = 0, fee = 0, minListings = 3, sellFactor = 1 } = {}) {
  const cells = new Map();
  for (const l of listings) {
    const g = l.stats?.[stat];
    const s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s) || !(l.price >= minPrice)) continue;
    const key = `${s}|${g}`;
    if (!cells.has(key)) cells.set(key, { s, g, prices: [] });
    for (let i = 0; i < Math.max(1, l.stock || 1); i++) cells.get(key).prices.push(l.price);
  }
  const list = [...cells.values()].map((c) => ({ s: c.s, g: c.g, n: c.prices.length, min: Math.min(...c.prices), sell: quantile(c.prices, sellQuantile), median: quantile(c.prices, 0.5) }));
  const bySlots = new Map();
  // only states with enough listings set a price: one stray listing must not decide what an item is worth
  for (const c of list.filter((x) => x.n >= minListings)) { if (!bySlots.has(c.s)) bySlots.set(c.s, []); bySlots.get(c.s).push(c); }
  for (const arr of bySlots.values()) arr.sort((a, b) => a.g - b.g);
  const after = (p) => (p == null ? null : p * (1 - fee) * sellFactor);
  function price(s, g) {
    const exact = list.find((c) => c.s === s && c.g === g && c.n >= minListings);
    if (exact) return { value: after(exact.sell), conf: "listed", n: exact.n };
    const thin = list.find((c) => c.s === s && c.g === g);
    const row = bySlots.get(s);
    if (row?.length) {
      const lo = [...row].reverse().find((c) => c.g < g), hi = row.find((c) => c.g > g);
      const cap = (v) => (thin && thin.sell != null ? Math.min(v, thin.sell) : v);
      // prices grow roughly by a factor per stat point, not by a fixed amount: interpolate in log space, so a state one point above a
      // failed item is priced near the failed item, not a straight share of the way to a god-scrolled one
      const t = (g - lo?.g) / (hi?.g - lo?.g);
      if (lo && hi) return { value: after(cap(lo.sell > 0 && hi.sell > 0 ? lo.sell * Math.pow(hi.sell / lo.sell, t) : lo.sell + (hi.sell - lo.sell) * t)), conf: "interpolated", n: thin?.n ?? 0 };
      // outside the well-supported range: never price above the nearest lower state, and below the lowest state price at that state
      const near = lo || hi;
      if (near) return { value: after(cap(lo ? lo.sell : hi.sell * 0.5)), conf: "nearest", n: thin?.n ?? 0 };
    }
    return npc ? { value: npc, conf: "npc", n: 0 } : { value: null, conf: "none", n: 0 };
  }
  return { cells: list, price, stat, maxSlots, sellQuantile, fee, sellFactor };
}

const key = (s, g, unit) => `${s}|${Math.round(g / unit)}`;

/**
 * Best value of an item in state (s, g) when you may sell it or apply scrolls (profit mode).
 * scrolls: [{ id, label, success, gain, price }]. Returns { value, action, scroll, sell }.
 */
/** riskTol: how much expected value (as a share) you accept losing to try the 10% scroll first: a failed Greater scroll is simply sold with one slot less. 0 = always the plan with the best average. */
export const settings = { riskTol: 0 };
export function makeSolver({ scrolls, market, unit = 1, destroy = 0 }) {
  const memo = new Map();
  const rec = (s0, g0) => {
    const k = key(s0, g0, unit);
    if (memo.has(k)) return memo.get(k);
    const sellP = market.price(s0, g0).value;
    let best = { value: sellP ?? -Infinity, action: sellP == null ? "none" : "sell", sell: sellP, gross: sellP ?? 0, spend: 0 };
    let risky = null;
    if (s0 > 0) {
      for (const sc of scrolls) {
        if (!(sc.price >= 0) || sc.price == null) continue;
        const okR = rec(s0 - 1, g0 + sc.gain), badR = rec(s0 - 1, g0);
        const ok = okR.value, bad = badR.value;
        const d = sc.destroyOnFail ?? destroy;                 // chance the item is destroyed when this scroll FAILS
        const keepP = (1 - sc.success) * (1 - d);          // chance of keeping the failed item; a sure scroll never reaches the failed state, so an unpriced one must not count (0 * -Infinity is NaN)
        const v = -sc.price + sc.success * ok + (keepP > 0 ? keepP * bad : 0);
        // the same plan split in what it sells for and what the scrolls cost on the way (expected values)
        const keep = (1 - sc.success) * (1 - d);
        const gross = sc.success * okR.gross + (keep > 0 ? keep * badR.gross : 0), spend = sc.price + sc.success * okR.spend + (keep > 0 ? keep * badR.spend : 0);
        const cand = { value: v, action: "scroll", scroll: sc, sell: sellP, gross, spend };
        if (v > best.value) best = cand;
        if (sc.success <= 0.1 && !(sc.destroyOnFail > 0)) { if (!risky || v > risky.value) risky = cand; }   // the Greater (10%) scroll
      }
      // prefer the gamble when it costs little: the failed item is just sold one slot lighter
      if (settings.riskTol > 0 && risky && risky.value >= best.value - settings.riskTol * Math.max(Math.abs(best.value), 1)) best = risky;
    }
    memo.set(k, best);
    return best;
  };
  return rec;
}

export function solveValue({ s, g, scrolls, market, unit = 1, destroy = 0 }) {
  const rec = makeSolver({ scrolls, market, unit, destroy });
  const top = rec(s, g);
  // the plan: follow the all-success line and say what to do after the first failure at each step
  const plan = [];
  let cs = s, cg = g;
  for (let i = 0; i < 12; i++) {
    const st = rec(cs, cg);
    if (st.action !== "scroll") { plan.push({ s: cs, g: cg, do: st.action === "sell" ? "sell" : "stop", sellFor: st.sell }); break; }
    const failState = rec(cs - 1, cg);
    plan.push({ s: cs, g: cg, do: "scroll", scroll: st.scroll, onFail: failState.action === "scroll" ? `scroll ${failState.scroll.label}` : failState.action === "sell" ? `sell for ${Math.round(failState.sell)}` : "stop" });
    cs -= 1; cg += st.scroll.gain;
  }
  return { ...top, plan };
}

/**
 * Every state the plan can reach, as if/else rows: what to do at each, where a pass leads, where a fail leads, how often
 * you get there, and what a sale brings. { rows, destroyed, spend, gross, value }. Rows are numbered from 1 (the start).
 */
export function policyTable({ s, g, scrolls, market, unit = 1, destroy = 0, price = 0 }) {
  const rec = makeSolver({ scrolls, market, unit, destroy });
  const rows = [], at = new Map();
  const slot = (s0, g0) => { const k = key(s0, g0, unit); if (!at.has(k)) { at.set(k, rows.length); rows.push({ n: rows.length + 1, s: s0, g: g0 }); } return at.get(k); };
  slot(s, g);
  for (let i = 0; i < rows.length && i < 60; i++) {
    const r = rows[i], st = rec(r.s, r.g);
    if (st.action === "scroll") {
      const d = st.scroll.destroyOnFail ?? destroy, sc_ok = st.scroll.success;
      Object.assign(r, { kind: "scroll", scroll: st.scroll, destroy: d, ok: slot(r.s - 1, r.g + st.scroll.gain), bad: d < 1 && sc_ok < 1 ? slot(r.s - 1, r.g) : null });
    } else {
      const p = market.price(r.s, r.g);
      Object.assign(r, { kind: st.action === "sell" ? "sell" : "stuck", sellFor: st.sell, listed: p.n, conf: p.conf });
    }
  }
  // how often each row is reached (slots only go down, so process from the most slots to the fewest)
  const P = rows.map(() => 0); P[0] = 1;
  let destroyed = 0, spend = 0, gross = 0;
  for (const i of rows.map((_, k) => k).sort((a, b) => rows[b].s - rows[a].s)) {
    const r = rows[i]; r.p = P[i];
    if (r.kind === "scroll") {
      const sc = r.scroll;
      spend += P[i] * sc.price;
      P[r.ok] += P[i] * sc.success;
      if (r.bad != null) P[r.bad] += P[i] * (1 - sc.success) * (1 - r.destroy);
      destroyed += P[i] * (1 - sc.success) * r.destroy;
    } else if (r.kind === "sell") gross += P[i] * (r.sellFor ?? 0);
  }
  return { rows, destroyed, spend, gross, value: gross - spend - price };
}

/** The same kind of table for the cheapest-route result of buildCost (it may sell a failed item and start again). */
export function routeTable(built) {
  const { F, sellAt, start } = built.explain;
  const rows = [], at = new Map();
  const slot = (s0, g0) => { const k = s0 + "|" + g0; if (!at.has(k)) { at.set(k, rows.length); rows.push({ n: rows.length + 1, s: s0, g: g0 }); } return at.get(k); };
  slot(start.s, start.g);
  for (let i = 0; i < rows.length && i < 60; i++) {
    const r = rows[i], a = F(r.s, r.g, i === 0);
    if (a.act === "scroll") { const d = a.scroll.destroyOnFail ?? 0, sc_ok = a.scroll.success; Object.assign(r, { kind: "scroll", scroll: a.scroll, destroy: d, ok: slot(r.s - 1, r.g + a.scroll.gain), bad: d < 1 && sc_ok < 1 ? slot(r.s - 1, r.g) : null }); }
    else if (a.act === "done") r.kind = "done";
    else if (a.act === "abandon") Object.assign(r, { kind: "abandon", sellFor: sellAt(r.s, r.g) });
    else Object.assign(r, { kind: "stuck", sellFor: sellAt(r.s, r.g) });
  }
  const P = rows.map(() => 0); P[0] = 1;
  let done = 0, spend = 0, resale = 0, destroyed = 0;
  for (const i of rows.map((_, k) => k).sort((a, b) => rows[b].s - rows[a].s)) {
    const r = rows[i]; r.p = P[i];
    if (r.kind === "scroll") { spend += P[i] * r.scroll.price; P[r.ok] += P[i] * r.scroll.success; if (r.bad != null) P[r.bad] += P[i] * (1 - r.scroll.success) * (1 - r.destroy); destroyed += P[i] * (1 - r.scroll.success) * r.destroy; }
    else if (r.kind === "done") done += P[i];
    else resale += P[i] * (r.sellFor ?? 0);
  }
  return { rows, done, spend, resale, destroyed, attempts: done > 0 ? 1 / done : Infinity };
}

/**
 * Prices only from states with enough listings: a failed item is only "sold" where the market really lists that state.
 * Also never above what a strictly better state (at least as many slots AND at least as much of the stat) sells for:
 * a state's price also depends on stats the lab does not track, so one expensive cell must not lift a cheaper, better one.
 */
/**
 * With `scrolls`, also never above what it costs to MAKE that state: a listed item with more slots plus the sure (100%) scrolls needed to reach
 * the stat, using up the extra slots. Nobody pays more for "0 slots, +1" than for a clean item and one 100% scroll.
 */
export function makeCost(listed, scrolls = []) {
  const sure = scrolls.filter((x) => x.success >= 0.999 && !(x.destroyOnFail > 0) && x.gain > 0 && x.price > 0).sort((a, b) => a.price / a.gain - b.price / b.gain)[0];
  return (s, g) => {
    let best = Infinity;
    for (const c of listed) {
      if (c.s < s) continue;
      if (c.g >= g) { best = Math.min(best, c.v); continue; }
      if (!sure) continue;
      const k = Math.ceil((g - c.g) / sure.gain);
      if (k <= c.s - s) best = Math.min(best, c.v + k * sure.price);
    }
    return best;
  };
}
// capByMake: off by default. A clean item can be listed far below its worth, and the 100% scroll price is not always known or
// considered by buyers, so "clean + sure scrolls" is a hint, not a hard ceiling. Turn it on only where both prices are reliable.
export function strictMarket(market, { npc = 0, estimates = true, scrolls = [], capByMake = false } = {}) {
  const listed = market.cells.filter((c) => c.n >= 3).map((c) => ({ s: c.s, g: c.g, v: market.price(c.s, c.g).value })).filter((c) => c.v != null);
  const cache = new Map();
  const made = capByMake ? makeCost(listed, scrolls) : () => Infinity;
  const cap = (s, g, v) => Math.min(v, made(s, g), ...listed.filter((c) => c.s >= s && c.g >= g && !(c.s === s && c.g === g)).map((c) => c.v));
  return { ...market, npc, price: (s, g) => {
    const p = market.price(s, g);
    const k = s + "|" + g;
    if (!cache.has(k)) {
      let r;
      // a state between two listed states with the same slots left may be priced from them (flagged "interpolated"); never beyond them
      if (p.conf === "listed" || (estimates && p.conf === "interpolated")) r = { ...p, value: cap(s, g, p.value) };
      else r = npc > 0 ? { value: npc, conf: "npc", n: 0 } : { value: null, conf: "none", n: p.n };   // nobody lists it: only the NPC buys it
      if (r.conf !== "npc" && npc > r.value) r = { value: npc, conf: "npc", n: 0 };                    // the NPC always pays at least its own price
      cache.set(k, r);
    }
    return cache.get(k);
  } };
}

/** Rank listings to buy: expected profit = value of the best plan − the price paid (and a plain flip for comparison). */
export function merchRank({ listings, scrolls, market, stat = "watk", unit = 1, destroy = 0, capital = Infinity, minProfit = 0 }) {
  const out = [];
  const memo = new Map();
  for (const l of listings) {
    const g = l.stats?.[stat], s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s) || !(l.price > 0) || l.price > capital) continue;
    const k = key(s, g, unit);
    if (!memo.has(k)) memo.set(k, solveValue({ s, g, scrolls, market, unit, destroy }));
    const r = memo.get(k);
    if (!Number.isFinite(r.value)) continue;
    const flipValue = market.price(s, g).value;
    const profit = r.value - l.price;
    if (profit < minProfit) continue;
    out.push({ price: l.price, s, g, value: r.value, profit, spend: r.spend ?? 0, invested: l.price + (r.spend ?? 0), roi: profit / (l.price + (r.spend ?? 0)), action: r.action, firstScroll: r.scroll?.label || null, firstTier: r.scroll?.tier || null, plan: r.plan, flipProfit: flipValue == null ? null : flipValue - l.price, gross: r.gross, listed_at: l.listed_at ?? null, conf: market.price(s, g).conf });
  }
  return out.sort((a, b) => b.profit - a.profit);
}

/**
 * Cheapest expected net cost to END UP with an item of stat >= target, including selling failures and starting again.
 * starts: where you may begin: [{ s, g, price }] (clean items, partly scrolled ones). Fixed point: W = min over starts of price + F(s, g).
 * Returns { cost, start, restarts (expected extra attempts), scrollsExpected, policy } or null when it cannot be reached.
 */
export function buildCost({ starts, scrolls, market, target, unit = 1, destroy = 0, maxRetries = 8 }) {
  if (!starts.length) return null;
  const maxGain = Math.max(0, ...scrolls.map((x) => x.gain || 0));
  const minScroll = Math.min(...scrolls.map((x) => x.price ?? Infinity));
  // F is built per start: a failed try can be resold for at most what it cost you (start price + the cheapest scroll per slot used),
  // otherwise buying part-built items and reselling them would look like free money and hide the real cost of the route.
  const evaluate = (W, restricted = false) => {
    const mk = (st) => {
    const memo = new Map();
    const F = (s, g, noAbandon = false) => {
      if (g >= target - 1e-9) return { cost: 0, act: "done" };
      const k = key(s, g, unit) + (noAbandon ? "!" : "");
      if (memo.has(k)) return memo.get(k);
      const m = Math.min(market.price(s, g).value ?? 0, st.price + Math.max(0, st.s - s) * (Number.isFinite(minScroll) ? minScroll : 0));
      // abandon = sell this one and start again; not allowed right after buying (that would only be a free round trip)
      const mayAbandon = !restricted || s === 0 || g + s * maxGain < target - 1e-9;
      let best = noAbandon || !mayAbandon ? { cost: Infinity, act: "none" } : { cost: W - m, act: "abandon" };
      if (s > 0) {
        for (const sc of scrolls) {
          if (!(sc.price >= 0)) continue;
          const ok = F(s - 1, g + sc.gain).cost, bad = F(s - 1, g).cost;
          const d = sc.destroyOnFail ?? destroy;
          const c = sc.price + sc.success * ok + (1 - sc.success) * ((1 - d) * bad + d * W);
          if (c < best.cost) best = { cost: c, act: "scroll", scroll: sc };
        }
      }
      memo.set(k, best);
      return best;
    };
    return F;
    };
    let bestStart = null, bestF = null;
    for (const st of starts) {
      const F = mk(st);
      const c = st.price + F(st.s, st.g, true).cost;
      if (!bestStart || c < bestStart.cost) { bestStart = { ...st, cost: c }; bestF = F; }
    }
    return { F: bestF, mk, bestStart };
  };
  // Newton steps on W = g(W): g is piecewise linear and increasing, so this lands on the fixed point in a few rounds.
  // Start high: with a big W nobody abandons, so g(W) < W and the steps walk down to the true fixed point.
  const big = Math.max(...starts.map((x) => x.price)) * 1e4;
  let W = big, limited = false;
  let restrictedMode = false;
  const newton = () => {
    for (let i = 0; i < 80; i++) {
      const g0 = evaluate(W, restrictedMode).bestStart.cost, g1 = evaluate(W + 1, restrictedMode).bestStart.cost;
      if (!Number.isFinite(g0) || !Number.isFinite(g1)) return false;
      const slope = g1 - g0;
      if (slope >= 1 - 1e-12) return false;          // selling and rebuying earns more than finishing: no finite cost
      const next = (g0 - slope * W) / (1 - slope);
      if (!Number.isFinite(next)) return false;
      if (Math.abs(next - W) < 1e-7) { W = next; return true; }
      W = next;
    }
    return true;
  };
  if (!newton()) {
    // The market pays more for part-built items than they cost to build, so "sell early and rebuy" would loop forever.
    // Fall back to a plain plan: keep scrolling, and sell only when the slots are used up or the target is out of reach.
    limited = true; restrictedMode = true; W = big;
    if (!newton()) return null;
  }
  let ev;
  // Choose the policy a hair above the solved cost: right at it a "buy, scroll, resell at cost, repeat" loop ties with the real plan and the walk can pick the loop (which never finishes).
  ev = evaluate(W * (1 + 1e-6) + 1, restrictedMode);
  const st = ev.bestStart;
  let cheapestNow = null;
  for (const x of starts) { const c = (x.min ?? x.price) + ev.mk(x)(x.s, x.g, true).cost; if (Number.isFinite(c) && (!cheapestNow || c < cheapestNow.cost)) cheapestNow = { s: x.s, g: x.g, price: x.min ?? x.price, cost: c }; }
  // walk the success line for the policy text
  const policy = [];
  let s = st.s, g = st.g;
  for (let i = 0; i < 12; i++) {
    const a = ev.F(s, g, i === 0);
    if (a.act !== "scroll") { policy.push({ s, g, do: a.act }); break; }
    policy.push({ s, g, do: "scroll", scroll: a.scroll, onFail: ev.F(s - 1, g).act === "scroll" ? `scroll ${ev.F(s - 1, g).scroll.label}` : ev.F(s - 1, g).act });
    s -= 1; g += a.scroll.gain;
  }
  const sellAt = (s0, g0) => Math.min(market.price(s0, g0).value ?? 0, st.price + Math.max(0, st.s - s0) * (Number.isFinite(minScroll) ? minScroll : 0));
  return { cost: W, start: { s: st.s, g: st.g, price: st.price }, cheapestNow, policy, target, limited, explain: { F: ev.F, sellAt, start: { s: st.s, g: st.g } } };
}

/** Cheapest listing already at or above the target (buying it finished). */
export function cheapestAtLeast(listings, { stat = "watk", target }) {
  let best = null;
  for (const l of listings) {
    const g = l.stats?.[stat];
    if (Number.isFinite(g) && g >= target && l.price > 0 && (!best || l.price < best.price)) best = l;
  }
  return best;
}

/**
 * Starting points from listings, one per (slots, stat) cell: price = a typical ask (quantile, used when you must buy again and again),
 * min = the cheapest ask (what you pay for the first one). Using the cheapest ask for every restart would assume endless lowball listings.
 */
export function startsFromListings(listings, { stat = "watk", quantileAsk = 0.25 } = {}) {
  const cells = new Map();
  for (const l of listings) {
    const g = l.stats?.[stat], s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s) || !(l.price > 0)) continue;
    const k = `${s}|${g}`;
    if (!cells.has(k)) cells.set(k, { s, g, prices: [] });
    cells.get(k).prices.push(l.price);
  }
  return [...cells.values()].map((c) => ({ s: c.s, g: c.g, price: quantile(c.prices, quantileAsk), min: Math.min(...c.prices), n: c.prices.length }));
}

/** How a listing compares with the typical clean one: below / average / above, by percentile of clean listings' stat. */
export function conditionOf(listing, clean, { stat = "watk", maxSlots = 7 } = {}) {
  const g = listing.stats?.[stat], s = listing.slots ?? listing.stats?.slots;
  const vals = clean.map((c) => c.stats?.[stat]).filter(Number.isFinite).sort((a, b) => a - b);
  if (!Number.isFinite(g) || !Number.isFinite(s) || !vals.length) return { kind: "unknown" };
  const used = maxSlots - s;
  if (used > 0) return { kind: "pre-scrolled", used };
  const med = quantile(vals, 0.5), lo = quantile(vals, 0.33), hi = quantile(vals, 0.67);
  return { kind: g < lo ? "below average" : g > hi ? "above average" : "average", used: 0, median: med };
}

/**
 * Drop listings that cannot be real prices: far below or above what the same state normally sells for
 * (mistakes, lowball bait, listings already gone). Reference = the median of listings in the same state (interpolated
 * from neighbouring states when it has fewer than minListings). Returns { kept, removed }.
 */
/**
 * Price fences for listings whose stats are not known (slots or the stat missing): in log price, the Tukey IQR fences (Q1 - k*IQR, Q3 + k*IQR)
 * and a +-z sigma band around the median (the robust sigma is 1.4826 * MAD); a price must be outside BOTH to be called an outlier, so a spread-out
 * but honest market is not cut. Returns { lo, hi } in meso, or null when there are fewer than `min` prices.
 */
export function priceFences(prices, { k = 1.5, z = 2, min = 8 } = {}) {
  const p = prices.filter((x) => x > 0).map(Math.log).sort((a, b) => a - b);
  if (p.length < min) return null;
  const q = (f) => { const i = (p.length - 1) * f, lo = Math.floor(i), hi = Math.ceil(i); return p[lo] + (p[hi] - p[lo]) * (i - lo); };
  const q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1, med = q(0.5);
  const mad = [...p].map((x) => Math.abs(x - med)).sort((a, b) => a - b)[Math.floor(p.length / 2)], sig = 1.4826 * mad;
  const lo = Math.max(q1 - k * iqr, med - z * sig), hi = Math.min(q3 + k * iqr, med + z * sig);   // outside both = outlier
  return { lo: Math.exp(Math.min(lo, med)), hi: Math.exp(Math.max(hi, med)) };
}

export function cleanListings(listings, { stat = "watk", low = 0.3, high = 3, minListings = 3 } = {}) {
  const ref = buildMarket(listings, { stat, sellQuantile: 0.5, minListings });
  const kept = [], removed = [];
  // listings with no usable stats cannot be placed in a state, so their prices are judged against each other (IQR and sigma fences):
  // a price outside the fences is only stated as an outlier: the reason (scrolled, bricked, a mistake) is not known, so none is assumed.
  const unknown = listings.filter((l) => !Number.isFinite(l.stats?.[stat]) || !Number.isFinite(l.slots ?? l.stats?.slots));
  const fence = priceFences(unknown.map((l) => l.price));
  for (const l of listings) {
    const g = l.stats?.[stat], s = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(g) || !Number.isFinite(s)) {
      if (fence && l.price > fence.hi) removed.push({ ...l, reason: "outlier: priced far above the other listings (stats unknown)", usual: fence.hi });
      else if (fence && l.price < fence.lo) removed.push({ ...l, reason: "outlier: priced far below the other listings (stats unknown)", usual: fence.lo });
      else kept.push(l);
      continue;
    }
    const r = ref.price(s, g).value;
    if (r != null && r > 0 && (l.price < r * low || l.price > r * high)) removed.push({ ...l, reason: l.price < r * low ? "far below usual" : "far above usual", usual: r });
    else kept.push(l);
  }
  return { kept, removed };
}

/** Keep listings posted within the last `minutes` minutes (0 or null = no limit). Listings with no time are dropped when a limit is set. */
export function withinMinutes(listings, minutes, now = Date.now()) {
  if (!minutes) return listings;
  return listings.filter((l) => l.listed_at && now - Date.parse(l.listed_at) <= minutes * 60000);
}

/**
 * The site lists only the stats an item has (a zero is left out). So: a listing whose other stats were read but not this one has
 * it at 0. When NO listing of the item had any stat read, every listing with known slots counts as `base` instead (an assumption:
 * `filled` counts them, 0 otherwise). Returns { rows, filled }.
 */
export function withStat(all, stat, base) {
  const read = (l) => Object.keys(l.stats || {}).some((k) => k !== "slots");
  const anyRead = all.some(read);
  let filled = 0;
  const rows = all.map((l) => {
    if (Number.isFinite(l.stats?.[stat])) return l;
    const sl = l.slots ?? l.stats?.slots;
    if (!Number.isFinite(sl)) return l;
    if (read(l)) return { ...l, stats: { ...l.stats, slots: sl, [stat]: 0 } };     // shown stats, this one absent: it is 0
    if (anyRead) return l;                                                        // other listings were read, this one was not: unknown, left out
    filled++;
    return { ...l, stats: { ...l.stats, slots: sl, [stat]: base }, assumed: true };
  });
  return { rows, filled };
}

/**
 * Every choice at one state, side by side, so no option is ruled out by a habit ("always the 100%", "never Chaos"):
 * sell it as it is, or each scroll once, with the value of playing the best way on after it passes or fails.
 * Returns rows { action: "sell" | "scroll", scroll, value, spend, pPass, pBoom, vsBest, best } sorted best first.
 * value = expected meso at the end (sale prices after fee, scroll prices on the way already taken off), same as makeSolver.
 */
export function optionTable({ s, g, scrolls, market, unit = 1, destroy = 0 }) {
  const rec = makeSolver({ scrolls, market, unit, destroy });
  const top = rec(s, g), rows = [];
  const sellP = market.price(s, g).value;
  if (sellP != null) rows.push({ action: "sell", scroll: null, value: sellP, spend: 0, pPass: null, pBoom: 0 });
  if (s > 0) for (const sc of scrolls) {
    if (!(sc.price >= 0) || sc.price == null) continue;
    const okR = rec(s - 1, g + sc.gain), badR = rec(s - 1, g), d = sc.destroyOnFail ?? destroy;
    const value = -sc.price + sc.success * okR.value + (1 - sc.success) * (1 - d) * badR.value;
    rows.push({ action: "scroll", scroll: sc, value, spend: sc.price, pPass: sc.success, pBoom: (1 - sc.success) * d, ifPass: okR.value, ifFail: (1 - d) * badR.value });
  }
  rows.sort((a, b) => b.value - a.value);
  const best = rows[0]?.value ?? -Infinity;
  return rows.map((r, i) => ({ ...r, vsBest: r.value - best, best: i === 0 })).filter((r) => Number.isFinite(r.value)).map((r) => ({ ...r, solverValue: top.value }));
}
