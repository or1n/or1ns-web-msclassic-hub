// Builds the inflation / timing report from the hub database: drift per basket, when crate items hit their low, and which items beat drift.
import { displayName } from "./item-cleanup.mjs";
import { gameRecipes } from "./game-crafting.mjs";
import { notSuspectSql } from "./price-check.mjs";
import { median } from "./stats.mjs";
import { mesoDaily } from "./meso-source.mjs";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import * as I from "../formulas/inflation.mjs";
import * as A from "../formulas/analogs.mjs";
import { cashInsights } from "./cash-insights.mjs";

const pack = (dr) => ({ perDay: dr.perDay, perWeek: dr.perWeek, perMonth: dr.perMonth, daysUsed: dr.daysUsed, days: dr.days.map((x) => ({ t: I.dayStr(x.day), index: +x.index.toFixed(4), n: x.n })) });

export function buildInflation(db, DATA) {
  // ONE series per item from every source: the latest days come from cozy.markets / meso.watch (their typical price), then the item's own sale prices,
  // and meowdb fills the long history. Same item, same day: the first source in that order wins, so nothing is counted twice.
  const meta = new Map(db.prepare("SELECT id, name, site_category cat, site_sub sub FROM items").all().map((r) => [r.id, r]));
  const layers = { listed: new Map(), sales: new Map(), meowdb: new Map() };
  const put = (layer, id, day, price) => { const m = layers[layer].get(id) || layers[layer].set(id, new Map()).get(id); (m.get(day) || m.set(day, []).get(day)).push(price); };
  for (const r of db.prepare("SELECT item_id id, day, median m FROM daily_prices WHERE source = 'meowdb' AND median > 0").all()) put("meowdb", r.id, I.dayNum(r.day), r.m);
  for (const r of db.prepare(`SELECT item_id id, substr(sold_at,1,10) d, price p FROM sales s WHERE price > 0 AND ${notSuspectSql(db, "s")}`).all()) put("sales", r.id, I.dayNum(r.d), r.p);
  for (const r of db.prepare("SELECT item_id id, substr(captured_at,1,10) d, usual u FROM price_points WHERE usual > 0").all()) put("listed", r.id, I.dayNum(r.d), r.u);
  for (const r of mesoDaily(db)) put("listed", r.id, I.dayNum(r.day), r.m);   // meso.watch's own daily history, read per item
  const items = new Map(); let lastDay = 0;
  const ids = new Set([...layers.meowdb.keys(), ...layers.sales.keys(), ...layers.listed.keys()]);
  for (const id of ids) {
    const m = meta.get(id); if (!m) continue;
    const days = new Map();
    for (const layer of ["meowdb", "sales", "listed"]) for (const [d, a] of layers[layer].get(id) || []) { if (layer === "sales" && a.length < 2 && days.has(d)) continue; days.set(d, median(a)); }
    const pts = [...days.entries()].map(([day, price]) => ({ day, price })).sort((x, y) => x.day - y.day);
    if (pts.length < 2) continue;
    items.set(id, { id, name: m.name, cat: m.cat, sub: m.sub, pts, sources: ["meowdb", "sales", "listed"].filter((l) => layers[l].has(id)) });
    lastDay = Math.max(lastDay, pts[pts.length - 1].day);
  }
  if (!items.size) return { error: "no price history yet" };
  const sold = new Map();   // units sold a day: meowdb's sold candles, else the sale count over the days seen
  for (const r of db.prepare("SELECT item_id id, AVG(n) a FROM daily_prices WHERE source = 'meowdb-sold' AND n > 0 GROUP BY item_id").all()) sold.set(r.id, r.a);
  for (const [id, m] of layers.sales) if (!sold.has(id)) { const n = [...m.values()].reduce((t, a) => t + a.length, 0); sold.set(id, n / Math.max(1, m.size)); }

  // crate membership
  let idx = null; const f = join(DATA, "reference", "crate-index.json");
  if (existsSync(f)) try { idx = JSON.parse(readFileSync(f, "utf8")); } catch { /* none */ }
  const byName = new Map([...items.values()].map((x) => [x.name.toLowerCase(), x]));
  const crateOf = new Map(), runs = [];
  for (const c of idx?.crates || []) {
    const start = I.dayNum(c.start), end = c.end ? I.dayNum(c.end) : null;
    const run = { crate: c.crate, period: c.period ?? null, start, end, ends: end, members: [] };
    for (const it of c.items) { const x = byName.get(String(it.name).toLowerCase()) || byName.get((it.name === "White Bandage" ? "White Bandage (Alt)" : "").toLowerCase()); if (x) { run.members.push({ item: x, rate: it.rate }); if (!crateOf.has(x.id) || crateOf.get(x.id).start > start) crateOf.set(x.id, run); } }
    runs.push(run);
  }

  // baskets: ALL items, the items outside crates, scrolls, crate items, crate items after their sale
  const all = new Map(), market = new Map(), scrolls = new Map(), crateBasket = new Map(), settled = new Map(), groups = new Map();
  for (const x of items.values()) {
    const run = crateOf.get(x.id);
    if (x.pts.length >= 6) all.set(x.id, x.pts);
    if (run) { if (x.pts.length >= 6) crateBasket.set(x.id, x.pts); if (run.end != null && run.end + 7 <= lastDay) settled.set(x.id, x.pts.filter((p) => p.day > run.end + 7)); }
    else if (x.pts.length >= 10) market.set(x.id, x.pts);
    if ((x.cat === "Scroll" || x.sub === "Scroll") && x.pts.length >= 6) scrolls.set(x.id, x.pts);
    const g = run ? "Crate items" : x.sub || x.cat || "Other"; if (x.pts.length >= 6) (groups.get(g) || groups.set(g, new Map()).get(g)).set(x.id, x.pts);
  }
  const mk = (m, minItems = 5) => I.driftIndex(m, { minItems });
  const bs = { all: mk(all, 8), market: mk(market), scrolls: mk(scrolls, 4), crates: mk(crateBasket), cratesSettled: mk(settled) };
  const sizes = { all: all.size, market: market.size, scrolls: scrolls.size, crates: crateBasket.size, cratesSettled: settled.size };
  const byGroup = [...groups.entries()].filter(([, m]) => m.size >= 4).map(([g, m]) => { const d = mk(m, 3); return { group: g, items: m.size, perDay: d.perDay, perWeek: d.perWeek, perMonth: d.perMonth, daysUsed: d.daysUsed, days: d.days ? pack(d).days : [] }; }).filter((r) => r.perDay != null).sort((p, q) => q.items - p.items);
  // the headline figure and the deflator: base inflation (items with steady supply); crates alone run hotter because their supply stops, so they are shown next to it
  let best;
  if (bs.market.daysUsed >= 14 && sizes.market >= 20) best = { basket: "market", why: "base inflation: " + sizes.market + " items outside crates, scrolls and equipment, whose supply is steady (cozy.markets, meso.watch, sales and meowdb merged)" };
  else if (bs.all.daysUsed >= 14 && sizes.all >= 30) best = { basket: "all", why: "every item with a price history (" + sizes.all + " items)" };
  else if (bs.scrolls.daysUsed >= 10 && sizes.scrolls >= 8) best = { basket: "scrolls", why: "scroll prices (a scroll is the same every time)" };
  else best = { basket: "cratesSettled", why: "crate items after their sale ended: includes the price recovery once supply stopped, so it overstates true drift. Capture more of the market for a clean figure.", contaminated: true };
  const pick = bs[best.basket];
  best = { ...best, perDay: pick.perDay, perWeek: pick.perWeek, perMonth: pick.perMonth, daysUsed: pick.daysUsed, items: sizes[best.basket] };
  best.days = pack(pick).days;
  best.confidence = best.contaminated ? "low" : pick.daysUsed >= 30 && sizes[best.basket] >= 40 ? "high" : "medium";
  const useIdx = new Map(pick.days.map((x) => [x.day, x.index]));
  const baskets = Object.fromEntries(Object.entries(bs).map(([k, v]) => [k, { ...pack(v), items: sizes[k] }]));
  // fill days without an index value by carrying the last known level, so deflating never skips a day
  const days = [...useIdx.keys()].sort((x, y) => x - y); const carry = new Map(); if (days.length) { let last = useIdx.get(days[0]); for (let d = days[0]; d <= lastDay; d++) { if (useIdx.has(d)) last = useIdx.get(d); carry.set(d, last); } }

  // crate timing
  const crates = runs.map((r) => {
    const rec = r.members.map((m) => ({ m, c: I.cheapestDay(m.item.pts, r.start, r.end) })).filter((x) => x.c);
    if (!rec.length) return null;
    const life = I.lifeCurve(r.members.map((m) => ({ pts: m.item.pts, release: r.start })), { indexByDay: carry.size ? carry : null, maxDay: 45, minItems: 4 });
    const per = (fn) => median(rec.map(fn).filter((v) => v != null));
    return { crate: r.crate, period: r.period, start: I.dayStr(r.start), end: r.end != null ? I.dayStr(r.end) : null, items: rec.length,
      lowDay: per((x) => x.c.daysAfterRelease), lowVsStart: per((x) => x.c.vsStart), nowVsLow: per((x) => x.c.vsNow),
      lowAfterSale: rec.filter((x) => x.c.phase === "after the sale").length, life: life.map((x) => ({ k: x.k, ratio: +x.ratio.toFixed(3), lo: +x.lo.toFixed(3), hi: +x.hi.toFixed(3), n: x.n })) };
  }).filter(Boolean);
  // all runs together, the rule of thumb: when to buy
  const allLife = I.lifeCurve(runs.flatMap((r) => r.members.map((m) => ({ pts: m.item.pts, release: r.start }))), { indexByDay: carry.size ? carry : null, maxDay: 60, minItems: 6 });
  let cheapK = null; for (const x of allLife) if (!cheapK || x.ratio < cheapK.ratio) cheapK = x;

  // items: do they beat drift, and how liquid are they
  const out = [];
  for (const x of items.values()) {
    const run = crateOf.get(x.id);
    const b = I.beatsInflation(x.pts, carry), recent = I.recentStats(x.pts, carry);
    if (!b) continue;
    const last = x.pts[x.pts.length - 1], perDay = sold.get(x.id) ?? null;
    const net = (1 - 0.03) * (1 + b.real) - 1;      // keep after the 3% tax on the sale, drift already taken out
    const verdict = net > 0.05 && b.share >= 0.6 ? "beats" : net > 0 && b.share >= 0.45 ? "keeps pace" : "loses";
    out.push({ recent: recent && { perDay: recent.perDay, perDayLong: recent.perDayLong, vsBase: recent.vsBase, ageDays: recent.ageDays, n: recent.n }, sources: x.sources, id: x.id, name: x.name, group: run ? "Crate: " + run.crate : x.sub || x.cat || "Other", price: last.price, nominal: b.nominal, real: b.real, share: b.share, vol: b.vol, days: b.days, net, perDay, verdict });
  }
  // crate lifecycle: learn price against progress through the sale from crates that already ran, forecast the ones still running
  const today = I.dayNum(new Date().toISOString());
  const done = runs.filter((r) => r.end != null && r.end <= today && r.end - r.start <= 30 && r.members.length >= 5);   // every finished crate teaches, the Founder's too (each counts once per step)
  const learn = (pred) => I.phaseCurve(done.flatMap((r) => r.members.filter((m) => pred(m)).map((m) => ({ id: m.item.id, run: r.start, pts: m.item.pts, start: r.start, end: r.end }))), { indexByDay: carry.size ? carry : null, minItems: 5 });
  const models = { all: learn(() => true), rare: learn((m) => I.rateTier(m.rate) === "rare"), mid: learn((m) => I.rateTier(m.rate) === "mid"), common: learn((m) => I.rateTier(m.rate) === "common") };
  for (const k of ["rare", "mid", "common"]) if (models[k].length < 6) delete models[k];
  const timings = Object.fromEntries(Object.entries(models).map(([k, c]) => [k, I.timing(c, { graceP: 1.5 })]));
  const live = runs.filter((r) => r.end != null && today <= r.end + I.GRACE_DAYS).map((r) => {
    const learnable = r.end - r.start <= 30;   // a crate that runs for months (Aurora) has nothing like it to learn from
    const f = I.forecastRun(r, learnable ? r.members.map((m) => ({ name: m.item.name, rate: m.rate, price: m.item.pts[m.item.pts.length - 1]?.price, perDay: sold.get(m.item.id) ?? null, amp: I.itemAmp(m.item.pts, r, models[I.rateTier(m.rate)] || models.all, today) })) : [], models, today);
    return { crate: r.crate, period: r.period, start: I.dayStr(r.start), end: I.dayStr(r.end), graceEnds: I.dayStr(f.graceEnds), status: f.status, progress: +f.progress.toFixed(3), lengthDays: f.lengthDays,
      learnable, items: f.items.map((x) => ({ ...x, buyOn: I.dayStr(x.buyOn), sellOn: x.sellOn ? I.dayStr(x.sellOn) : null })).sort((a, b) => (b.edge ?? -9) - (a.edge ?? -9)) };
  });
  const forecast = { today: I.dayStr(today), learnedFrom: done.map((r) => r.crate + " " + I.dayStr(r.start)), graceDays: I.GRACE_DAYS, timing: timings, curves: Object.fromEntries(Object.entries(models).map(([k, c]) => [k, c.map((x) => ({ p: +x.p.toFixed(3), ratio: +x.ratio.toFixed(3), lo: +x.lo.toFixed(3), hi: +x.hi.toFixed(3), n: x.n, runs: x.runs }))])), live };
  // where each item comes from (faucets) and what eats it (sinks): crates, crafting, mob drops, NPC shops; from the saved item cards and the crafting list
  const crafted = new Map(), used = new Map(), cards = new Map();
  for (const r of gameRecipes(db)) { if (r.available !== false) crafted.set(String(r.name).toLowerCase(), r.discipline); for (const g of r.ingredients || []) used.set(String(g.name).toLowerCase(), (used.get(String(g.name).toLowerCase()) || 0) + 1); }
  for (const r of db.prepare("SELECT item_id id, json FROM cards").all()) { try { const j = JSON.parse(r.json); cards.set(r.id, { drops: (j.drops || []).filter((d) => d.active).length, npc: (j.buy || []).length }); } catch { /* skip */ } }
  for (const o of out) {
    const k = o.name.toLowerCase(), c = cards.get(o.id), run = crateOf.get(o.id);
    o.from = [run ? "crate" : null, crafted.has(k) ? "crafting" : null, c?.drops ? "mob drop" : null, c?.npc ? "NPC shop" : null].filter(Boolean);
    o.craftUse = used.get(k) || 0;     // recipes that use it up (a sink)
    o.known = !!(c || crafted.has(k) || run);
  }
  // every item: the price expected in 7 and 30 days (inflation plus its own fading real trend) and what that leaves after the 3% tax
  const rates = out.map((o) => o.recent?.perDay).filter(Number.isFinite), clamp = rates.length >= 20 ? [I.quantile(rates, 0.05), I.quantile(rates, 0.95)] : null;
  for (const o of out) {
    const f = (d) => I.forecastPrice({ price: o.price, inflDay: best.perDay || 0, realDay: o.recent?.perDay, realLong: o.recent?.perDayLong, n: o.recent?.n || 0, clamp }, d);
    o.f7 = f(7); o.f30 = f(30);
    o.gain30 = o.f30 != null && o.price > 0 ? o.f30 * 0.97 - o.price : null; o.gain30Pct = o.gain30 != null ? o.gain30 / o.price : null;
  }
  // ---- analog forecast: what items that looked like this one did next (formulas/analogs.mjs) ----
  // static facts per item: sold a day, worn vs listed (ClassicRank, cozy.markets), sold vs listed, crate and drop-rate percentile
  const ins = new Map(); try { for (const x of cashInsights({ db, DATA }).items || []) ins.set(String(x.name).toLowerCase(), x); } catch { /* no cash data */ }
  const rateP = new Map(); for (const r of runs) { const rs = r.members.filter((m) => m.rate != null).sort((a, b) => a.rate - b.rate); rs.forEach((m, i) => rateP.set(m.item.id, rs.length > 1 ? i / (rs.length - 1) : 0.5)); }
  const stats = new Map();
  for (const x of items.values()) {
    const c = ins.get(x.name.toLowerCase()), worn = c?.worn ?? null, listed = c?.listed_total ?? null, soldT = c?.sold_total ?? null;
    stats.set(x.id, { liq: sold.get(x.id) ?? 0, burn: worn != null && listed != null && worn + listed > 0 ? worn / (worn + listed) : 0, turn: soldT != null && listed != null && soldT + listed > 0 ? soldT / (soldT + listed) : 0.5, crate: crateOf.has(x.id), rateP: rateP.get(x.id) ?? 0.5, worn, listed, soldTotal: soldT });
  }
  const model = A.trainAnalogs(items, carry, stats, { horizon: 30, step: 7 });
  const infl30 = Math.pow(1 + (best.perDay || 0), 30) - 1;
  for (const o of out) {
    const x = items.get(o.id); if (!x) continue;
    const st = stats.get(o.id), f = A.featuresAt(x.pts, x.pts[x.pts.length - 1].day, carry, st, model.mktMedian);
    const a = A.predictAnalog(model, f, { selfId: o.id });
    o.facts = { burn: st?.burn ?? null, turn: st?.turn ?? null, worn: st?.worn ?? null, listed: st?.listed ?? null, soldTotal: st?.soldTotal ?? null, rateP: st?.crate ? st.rateP : null };
    if (a) {
      o.analog = { q10: a.q10, q50: a.q50, q90: a.q90, up: a.up, n: a.n, alike: a.alike.map((id) => items.get(id)?.name).filter(Boolean) };
      // the analog median replaces the trend forecast; the trend one stays as a fallback for items with too few look-alikes
      const nom = (r) => o.price * (1 + r) * (1 + infl30);
      o.f30 = nom(a.q50); o.f30lo = nom(a.q10); o.f30hi = nom(a.q90); o.f7 = o.price * Math.pow((1 + a.q50) * (1 + infl30), 7 / 30);
      o.gain30 = o.f30 * 0.97 - o.price; o.gain30Pct = o.gain30 / o.price; o.gain30Hi = o.f30hi * 0.97 - o.price;
      o.rate = A.perTime((1 + a.q50) * (1 + infl30) - 1, 30);
      o.extreme = a.q90 >= 1;   // one in ten look-alikes at least doubled in real terms
    }
    o.call30 = A.callOf(a, { infl30 });
  }
  // equips: which state sells (clean with every slot, or scrolled): the sales of the last 60 days by slots left
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const stQ = db.prepare(`SELECT item_id id, price, stats_json s FROM sales WHERE sold_at >= ? AND stats_json IS NOT NULL AND price > 0 AND ${notSuspectSql(db, "sales")}`);
  const byItem = new Map();
  for (const r of stQ.all(since)) { let j; try { j = JSON.parse(r.s); } catch { continue; } const sl = j?.sl ?? j?.slots; if (!Number.isFinite(sl)) continue; const m = byItem.get(r.id) || byItem.set(r.id, new Map()).get(r.id); (m.get(sl) || m.set(sl, []).get(sl)).push(r.price); }
  const maxSlots = new Map(db.prepare("SELECT name_key k, MAX(value) v FROM item_stats WHERE stat IN ('slots', 'upgrade_slots') AND value > 0 GROUP BY name_key").all().map((r) => [r.k, r.v]));   // a clean copy has every slot (cozy.markets / meowdb)
  for (const o of out) {
    const m = byItem.get(o.id); if (!m) continue;
    const top = maxSlots.get(o.name.toLowerCase()) ?? Math.max(...m.keys()), total = [...m.values()].reduce((t, a) => t + a.length, 0);
    o.maxSlots = top; o.states = [...m.entries()].map(([sl, a]) => ({ slots: sl, clean: sl === top, n: a.length, share: a.length / total, median: median(a) })).sort((a, b) => b.n - a.n).slice(0, 4);
  }
  const played = I.playsNow(out);
  // crate items get the analog numbers of the item too (same item, same look-alikes)
  const byId = new Map(out.map((o) => [o.name, o]));
  for (const r of live) for (const it of r.items) { const o = byId.get(it.name); if (o?.analog) { it.analog = o.analog; it.call30 = o.call30; it.extreme = o.extreme; it.facts = o.facts; } }
  // the sites' "(Test)" marker stays in `name` (lookups and joins use it); `label` is what a page shows
  for (const o of [...played, ...live.flatMap((r) => r.items)]) if (displayName(o.name) !== o.name) o.label = displayName(o.name);
  return { updated: new Date().toISOString(), lastDay: I.dayStr(lastDay), tax: 0.03, analogModel: { moments: model.n, used: model.rows.length, horizon: model.horizon }, best, baskets, byGroup, crates, buyWindow: cheapK ? { day: cheapK.k, ratio: cheapK.ratio, items: cheapK.n } : null, life: allLife.map((x) => ({ k: x.k, ratio: +x.ratio.toFixed(3), lo: +x.lo.toFixed(3), hi: +x.hi.toFixed(3), n: x.n })), forecast, items: played.sort((a, b) => (b.score ?? -9) - (a.score ?? -9)) };
}
