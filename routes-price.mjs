// Prices, variants, poll reports and forecast checks: what the apps and the extension read from the one resolver.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { knownItemId } from "./lib/db.mjs";
import { resolvePrices } from "./lib/price-resolve.mjs";
import { sinVariants } from "./lib/sin-variants.mjs";
import { recordPoll } from "./lib/item-poll.mjs";
import { deltaBase } from "./lib/listing-delta.mjs";
import { forecastScores } from "./lib/forecast-log.mjs";
import { calEntry } from "./routes-market-lib.mjs";

const factorOf = (db) => { const c = calEntry(db).value; return (id) => c?.items?.[id]?.factor ?? c?.priors?._all ?? null; };

export const priceRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/price", summary: "The one price of up to 500 items (?ids=1,2): { buy, sell, usual, low, n, window, source, ageH, confidence } each.", handler: (req, res, c) => {
    const ids = String(c.url.searchParams.get("ids") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
    if (!ids.length) return c.send(req, res, 400, { error: "ids=1,2,3 required" });
    return c.send(req, res, 200, { prices: resolvePrices(c.db, ids, { factor: factorOf(c.db) }) });
  } })
  .add({ method: "POST", path: "/api/sin/variants", limit: 256 * 1024, summary: "{ items: [{ hubId, slot, slots?, base? }], gains: { slot: { stat: biggest scroll gain } } } -> { items: { hubId: { name, variants } } }: the pre-scrolled versions listed in the last 6 hours, all items in one call.",
    body: s.object({ items: s.array(s.object({ hubId: s.int({ min: 1, max: Number.MAX_SAFE_INTEGER }), slot: s.string({ min: 1, max: 20 }), slots: s.optional(s.any()), base: s.optional(s.any()) }), { max: 600 }), gains: s.any() }),
    handler: (req, res, c) => c.send(req, res, 200, { items: sinVariants(c.db, c.body) }) })
  .add({ method: "GET", path: "/api/listings-base", summary: "?item_id=&window= : the scan a partial listings read can build on ({ scan_id, newest }), or {} when a full read is due.", handler: (req, res, c) => {
    const id = knownItemId(c.db, Number(c.url.searchParams.get("item_id")) || 0), window = Number(c.url.searchParams.get("window")) || 86400;
    return c.send(req, res, 200, (id != null && deltaBase(c.db, id, window)) || {});
  } })
  .add({ method: "POST", path: "/api/item-poll", limit: 256 * 1024, summary: "{ site, ds, ids }: these items were just read and had nothing new (so the queue knows we looked).",
    body: s.object({ site: s.string({ oneOf: ["cozy.markets", "meso.watch", "meowdb.com"] }), ds: s.string({ oneOf: ["listings", "sales", "prices", "snapshots"] }), ids: s.array(s.int({ min: 1, max: Number.MAX_SAFE_INTEGER }), { max: 5000 }) }),
    handler: (req, res, c) => {
      let n = 0;
      for (const raw of c.body.ids) { const id = knownItemId(c.db, raw); if (id != null) { recordPoll(c.db, c.body.site, id, c.body.ds, false); n++; } }
      return c.send(req, res, 200, { ok: true, recorded: n });
    } })
  .add({ method: "GET", path: "/api/forecast-check", summary: "How good the forecasts are: the last saved backtest against \"price stays flat\" and the scores of logged forecasts.", handler: (req, res, c) => {
    let backtest = null; try { backtest = JSON.parse(readFileSync(join(c.DATA, "reference", "backtest.json"), "utf8")); } catch { /* not run yet */ }
    return c.send(req, res, 200, { backtest, live: forecastScores(c.db) });
  } });
