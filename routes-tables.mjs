// Game-fact tables and the variant panel's maths, served by the hub (ROADMAP B9). The pages draw what these routes return;
// they no longer import /formulas/npc.mjs, jobs.mjs or scroll/{engine,variants}.mjs.
import { join } from "node:path";
import { MARKET_TAX } from "../../../shared/js/market-tax.mjs";
import { priceForSlots } from "./formulas/scroll/hot.mjs";
import * as MODEL from "./formulas/market-model.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { json } from "./routes-data-lib.mjs";
import { GRADE_NAMES, TOWNS, CRAFTS, DEFAULT_CITIZEN, shopDiscountPct, npcPricesFor } from "./formulas/npc.mjs";
import { ALL_JOBS } from "./formulas/jobs.mjs";
import { buildMarket, buildCost, cleanListings, strictMarket } from "./formulas/scroll/engine.mjs";
import { variantRoutes, soldAwareMarket } from "./formulas/scroll/variants.mjs";

const fin = (x) => (Number.isFinite(x) ? x : null);
const fixRoute = (r) => ({ ...r, value: fin(r.value), profit: fin(r.profit), firsts: (r.firsts || []).map((f) => ({ ...f, profit: fin(f.profit) })) });
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Citizenship and crafting tables: what the citizen box offers (grade names, towns, crafts, the discount of every grade 0..10). */
export const citizenTables = () => ({
  towns: TOWNS, gradeNames: GRADE_NAMES, crafts: CRAFTS, defaultCitizen: DEFAULT_CITIZEN,
  discounts: Array.from({ length: 11 }, (_, g) => shopDiscountPct(g)),
});

/**
 * One stat of the variant panel: resale market from the asks and sales, every variant's route, the partly scrolled states and the
 * cheapest way to a target. Input is what the panel already holds (book, scroll set, observations); output is finished, finite numbers.
 * @param {any} e { stat, book, scrolls[], asks[], sold[], npcPrice, sellFactor, target, itemHasNoStat }
 */
export function variantStat(e) {
  const k = String(e.stat || ""), book = e.book, set = priceForSlots(Array.isArray(e.scrolls) ? e.scrolls : [], book.slots, MODEL);
  const zero = (r) => (book.base === 0 && !Number.isFinite(r.stats?.[k]) && Number.isFinite(r.slots) ? { ...r, stats: { ...r.stats, [k]: 0 } } : r);
  const asks = (e.asks || []).map((r) => ({ price: r.price, slots: r.slots, stats: r.stats })).map(zero);
  const sold = (e.sold || []).map((o) => ({ price: o.price, slots: o.slots, stats: book.base === 0 && !Number.isFinite(o.stats?.[k]) ? { ...o.stats, [k]: 0 } : o.stats }));
  const kept = cleanListings(asks, { stat: k }).kept;
  const asked = strictMarket(buildMarket(kept, { stat: k, maxSlots: book.slots, minListings: 3, fee: MARKET_TAX, sellFactor: num(e.sellFactor, 1) }), { npc: num(e.npcPrice), scrolls: set });
  const market = soldAwareMarket(asked, sold, { stat: k });
  const routes = (set.length ? variantRoutes({ book, scrolls: set, market }) : book.variants.map((v) => ({ ...v, buy: v.price }))).map(fixRoute);
  const scr = (book.scrolled || []).filter((v) => v.price > 0);
  const scrRoutes = (set.length ? variantRoutes({ book, scrolls: set, market, rows: scr }) : scr.map((v) => ({ ...v, buy: v.price }))).map(fixRoute);
  let reach = null;
  if (e.target != null && set.length) {
    const starts = [...book.variants.map((v) => ({ ...v, s: book.slots })), ...(book.scrolled || [])].filter((v) => v.price > 0).map((v) => ({ s: v.s, g: v.g, price: v.price, min: v.askMin ?? v.price }));
    const r = starts.length ? buildCost({ starts, scrolls: set, market, target: Number(e.target) }) : null;
    reach = r ? { start: { g: r.start.g, s: r.start.s, price: fin(r.start.price) }, cost: fin(r.cost) } : null;
  }
  return { stat: k, routes, scrRoutes, reach };
}

const BODY = (v) => {
  if (!v || typeof v !== "object" || !Array.isArray(v.stats) || v.stats.length === 0 || v.stats.length > 12) return { ok: false, error: "body: { stats: [1 to 12 entries] }" };
  for (const e of v.stats) {
    if (!e || typeof e.stat !== "string" || !e.book || typeof e.book !== "object" || !Number.isFinite(e.book.slots) || !Array.isArray(e.book.variants)) return { ok: false, error: "each stat needs stat and a book with slots and variants" };
    for (const [key, max] of /** @type {[string, number][]} */ ([["scrolls", 200], ["asks", 20000], ["sold", 20000]])) if (e[key] != null && (!Array.isArray(e[key]) || e[key].length > max)) return { ok: false, error: `${key}: a list of at most ${max}` };
  }
  return { ok: true, value: v };
};

export const tableRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/citizen-tables", summary: "Citizenship tables: towns, grade names, crafts, default citizen and the shop discount of each grade 0 to 10",
    handler: async (req, res, c) => c.send(req, res, 200, citizenTables()) })
  .add({ method: "GET", path: "/api/job-names", summary: "The jobs a build can have (parked 3rd jobs left out)",
    handler: async (req, res, c) => c.send(req, res, 200, { jobs: ALL_JOBS }) })
  .add({ method: "GET", path: "/api/npc-prices", summary: "Cheapest NPC shop price of each item a player can buy: ?town=&grade=&discount= -> { prices: { name: { price, name, shop, town, rank } } }",
    handler: async (req, res, c) => {
      const q = new URL(req.url, "http://x").searchParams;
      const grade = Math.max(0, Math.min(10, Math.floor(num(q.get("grade"))))), town = TOWNS.includes(q.get("town")) ? q.get("town") : null;
      const d = q.get("discount"), discountPct = d != null && d !== "" && Number.isFinite(Number(d)) ? Math.max(0, Math.min(50, Number(d))) : null;
      const file = await json(join(c.DATA, "reference", "npc-shops.json"), null);
      c.send(req, res, 200, { prices: npcPricesFor(file?.shops || [], { town, grade, discountPct }) });
    } })
  .add({ method: "POST", path: "/api/variants/routes", limit: 4 * 1024 * 1024, body: BODY,
    summary: "Variant panel maths: { stats: [{ stat, book, scrolls[], asks[], sold[], npcPrice, sellFactor, target }] } -> { stats: [{ stat, routes[], scrRoutes[], reach }] }",
    handler: async (req, res, c) => c.send(req, res, 200, { stats: c.body.stats.map(variantStat) }) });
