import test from "node:test";
import assert from "node:assert/strict";
import { optionTable, cleanListings, withStat, policyTable, routeTable, strictMarket, buildMarket, merchRank, buildCost, cheapestAtLeast, startsFromListings, settings as engineSettings } from "./formulas/scroll/engine.mjs";
import { hotWays } from "./formulas/scroll/hot.mjs";
import * as MODEL from "./formulas/market-model.mjs";
import { freshOnly, preferFresh } from "../../../shared/js/fresh-listings.mjs";
import { runScroll } from "./lib/scroll-calc.mjs";
import { scrollInWorker, scrollRoutes } from "./routes-scroll.mjs";

const wire = (x) => JSON.parse(JSON.stringify(x));
// a deterministic claw market: 7 slots, W.ATK 17 base, clean and part-scrolled listings
let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const NOW = Date.parse("2026-12-20T12:00:00Z");
const listings = [];
for (let i = 0; i < 160; i++) {
  const s = 7 - Math.floor(rnd() * 4), g = 17 + Math.floor(rnd() * 8) + (7 - s);
  const price = Math.round((200_000 * Math.pow(1.35, g - 17) * (0.55 + 0.1 * s) * (0.9 + rnd() * 0.3)) / 1000) * 1000;
  listings.push({ price, slots: s, stock: 1, listed_at: new Date(NOW - Math.floor(rnd() * 100) * 60_000).toISOString(), channel: 1 + (i % 5), room: i % 7, shop: "shop" + (i % 9), shop_title: null, map_name: "Free Market <1>", was: null, stats: { slots: s, watk: g }, sig: "s" + i });
}
const scrolls = [
  { id: 1, label: "Claw ATT 100%", tier: "lesser", success: 1, gain: 1, price: 400_000 },
  { id: 2, label: "Claw ATT 60%", tier: "intermediate", success: 0.6, gain: 2, price: 150_000 },
  { id: 3, label: "Claw ATT 10%", tier: "greater", success: 0.1, gain: 5, price: 60_000 },
];
const st = { stat: "watk", maxSlots: 7, sellQ: 25, fee: 3, low: 50, high: 300, destroy: 0, riskTol: 5, capital: 0, ageMinutes: 60, base: 17, npc: 0, sellFactor: 1, target: null };

// the page's own composition before B9 (renderLabNow), the golden reference
function oldLab() {
  engineSettings.riskTol = st.riskTol / 100;
  const w = withStat(listings, st.stat, st.base);
  const clean = cleanListings(w.rows, { stat: st.stat, low: st.low / 100, high: st.high / 100 });
  const kept = clean.kept, m = buildMarket(kept, { stat: st.stat, maxSlots: 7, sellQuantile: 0.25, fee: 0.03, sellFactor: 1 });
  const strict = strictMarket(m, { npc: 0, scrolls });
  const gs = m.cells.map((c) => c.g), target = Math.min(Math.max(...gs), Math.min(...gs) + 4);
  const buyable = preferFresh(kept, { key: (l) => l.slots + "|" + l.stats.watk, now: NOW });
  const starts = startsFromListings(buyable, { stat: "watk" }).filter((x) => x.g < target);
  const built = buildCost({ starts, scrolls, market: strict, target, unit: 1, destroy: 0 });
  const fin = cheapestAtLeast(freshOnly(kept, 60, NOW), { stat: "watk", target }) || cheapestAtLeast(kept, { stat: "watk", target });
  const ranked = merchRank({ listings: freshOnly(kept, 60, NOW), scrolls, market: strict, stat: "watk", unit: 1, destroy: 0, capital: Infinity }).slice(0, 300);
  return { m, strict, kept, clean, target, built, fin, ranked };
}

test("lab: kept listings, cells, route, finished and merch rows equal the old in-page composition (through JSON)", async () => {
  const o = oldLab();
  const got = wire(await scrollInWorker("lab", { listings, st, scrolls, now: NOW }));
  assert.deepEqual(got.kept.map((l) => [l.price, l.slots, l.stats.watk]), wire(o.kept.map((l) => [l.price, l.slots, l.stats.watk])));
  assert.deepEqual(got.cells, wire(o.m.cells));
  assert.equal(got.route.target, o.target);
  assert.equal(got.route.built.cost, o.built.cost);
  assert.deepEqual(got.route.built.start, wire(o.built.start));
  assert.deepEqual(got.route.built.table.rows, wire(routeTable(o.built).rows));
  assert.equal(got.route.finished?.price, o.fin?.price);
  assert.deepEqual(got.merch.map((r) => [r.price, r.s, r.g, r.profit, r.firstScroll]), wire(o.ranked.map((r) => [r.price, r.s, r.g, r.profit, r.firstScroll])));
  assert.ok(got.merch.length > 0);
  assert.equal(got.removed.length, o.clean.removed.length);
});

test("policy and options equal policyTable and optionTable on the same market", async () => {
  const o = oldLab();
  const r = o.ranked[0];
  const p = wire(await scrollInWorker("policy", { listings, st, scrolls, s: r.s, g: r.g, price: r.price }));
  assert.deepEqual(p.table, wire(policyTable({ s: r.s, g: r.g, scrolls, market: o.strict, unit: 1, destroy: 0, price: r.price })));
  const opts = wire(await scrollInWorker("options", { listings, st, scrolls, s: 7, g: 17 }));
  assert.deepEqual(opts.rows, wire(optionTable({ s: 7, g: 17, scrolls, market: o.strict, unit: 1, destroy: 0 })));
});

test("hot equals hotWays on the same sets, with the page's filters applied after", () => {
  const sets = [{ item: { id: 1, name: "Claw", category: "Claw", job: "Thief", level: 30, game_id: 1472000 }, listings, maxSlots: 7, base: { watk: 17, slots: 7 }, scrollsByStat: { watk: scrolls }, cal: null }];
  const opt = { fee: 0.03, sellQ: 0.25, low: 0.5, high: 3, capital: 0, mode: "all", minP: 0.7, minRoi: 0.25, reactionMin: 30 };
  const got = wire(runScroll("hot", { sets, opt, filter: {}, now: NOW }));
  const ref = hotWays(sets, { ...opt, capital: Infinity, top: 20, now: NOW, model: MODEL }).filter((w) => w.kind !== "flip").sort((a, b) => b.profit - a.profit);
  assert.deepEqual(got.ways.map((w) => [w.price, w.profit, w.tier]), wire(ref.map((w) => [w.price, w.profit, w.tier])));
  assert.ok(got.ways.every((w) => !("outs" in w)));
  const none = runScroll("hot", { sets, opt, filter: { chars: [{ job: "Warrior", level: 10 }] }, now: NOW });
  assert.equal(none.ways.length, 0);
});

function post(path, body) {
  return new Promise((resolve) => {
    const req = Object.assign(Object.create(null), { method: "POST", url: path, headers: {}, bodyPromise: Promise.resolve(JSON.stringify(body)) });
    scrollRoutes.dispatch(req, {}, path, { db: null, send: (_q, _r, status, b) => resolve({ status, body: b }) }).then((h) => { if (!h) resolve({ status: 404 }); });
  });
}
test("routes: bad shapes are 400 before any work", async () => {
  assert.equal((await post("/api/scroll/lab", {})).status, 400);
  assert.equal((await post("/api/scroll/lab", { itemId: 1, settings: { ...st, stat: "nope" }, scrolls: [] })).status, 400);
  assert.equal((await post("/api/scroll/lab", { itemId: 1, settings: st, scrolls: new Array(121).fill({ success: 1, gain: 1, price: 1 }) })).status, 400);
  assert.equal((await post("/api/scroll/policy", { itemId: 1, settings: st, scrolls: [] })).status, 400);
  assert.equal((await post("/api/scroll/hot", { scrollsBySlot: { nope: {} } })).status, 400);
  assert.equal((await post("/api/scroll/compare", { settings: st, peerIds: new Array(61).fill(1), target: 20 })).status, 400);
});

test("D5: merch rows carry capital, odds and time to sell; gaps and conditions come with the lab", async () => {
  const cal = { perDay: 4, clearDays: 3 };
  const got = wire(await scrollInWorker("lab", { listings, st: { ...st, cal }, scrolls, now: NOW }));
  const r = got.merch[0];
  assert.equal(r.trade.invested, r.price + r.trade.spend);
  assert.ok(Math.abs(r.trade.profit - r.profit) < 1e-6);
  assert.equal(r.trade.sellDays, 3 * 0.25);
  assert.ok(r.trade.pProfit >= 0 && r.trade.pProfit <= 1 && ["sure", "steady", "gamble", "skip"].includes(r.trade.tier));
  assert.ok(got.overview.conditions.length > 0);
  assert.ok(got.gaps.every((x) => x.gapPct >= 0.15 && x.price < x.median));
});

test("D5: compare over several targets gives self-vs-buy rows with chance, capital and steps", async () => {
  const peers = [{ id: 9, name: "Claw A", icon_url: null, listings, base: { slots: 7, watk: 17 }, sellFactor: 1 }];
  const got = wire(await scrollInWorker("compare", { peers, st, scrolls, target: 22, targets: [20, 22, 24], now: NOW }));
  assert.deepEqual(got.rows.map((x) => x.target), [20, 22, 24]);
  for (const x of got.rows) {
    if (x.route != null && x.finished != null) assert.equal(x.verdict, x.route < x.finished ? "scroll" : "buy finished");
    if (x.route != null) { assert.ok(x.chance > 0 && x.chance <= 1); assert.ok(x.capital >= x.start); }
  }
  assert.ok(got.rows.some((x) => x.route != null));
});
