// D7 routes: inert cozy.markets page data from the extension (lib/site-data.mjs). Bodies are checked; unknown keys are dropped; no player or shop names.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { itemPage } from "./lib/item-page.mjs";
import { unresolvedQueue } from "./lib/resolve-item.mjs";
import { MAX_CHARTS, MAX_SERIES, chartPlan, fileCharts, itemCharts } from "./lib/chart-data.mjs";
import { MAX_DEALS, MAX_HISTORY_DAYS, MAX_SHOP_ROWS, MAX_SOURCES, SOURCE_KINDS, fileDeals, fileItemHistory, fileItemSources, filePulse, fileShop, itemHistory, itemShopStock, itemSources, recentDeals } from "./lib/site-data.mjs";

const objects = (max) => s.array((v, p) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${p || "item"}: must be an object` }), { min: 0, max });
const ID = s.int({ min: 1, max: Number.MAX_SAFE_INTEGER });

export const siteDataRoutes = createRouteTable()
  .add({
    method: "POST", path: "/api/site/item-sources", limit: 64 * 1024,
    summary: `Inert capture of where an item comes from (cozy.markets item page): { item, sources: [{ kind: ${SOURCE_KINDS.join("|")}, ref, name, level?, maps?: [{ name, region }], score? }] } (at most ${MAX_SOURCES}).`,
    body: s.object({ item: ID, sources: objects(MAX_SOURCES) }),
    handler: (req, res, c) => c.send(req, res, 200, fileItemSources(c.db, c.body)),
  })
  .add({
    method: "POST", path: "/api/site/item-history", limit: 256 * 1024,
    summary: `Inert capture of an item's daily market numbers: { item, days: [{ day, sales, volume, listings, low, listed_median, sold_median, usual }] } (at most ${MAX_HISTORY_DAYS} days).`,
    body: s.object({ item: ID, days: objects(MAX_HISTORY_DAYS) }),
    handler: (req, res, c) => c.send(req, res, 200, fileItemHistory(c.db, c.body)),
  })
  .add({
    method: "POST", path: "/api/site/item-charts", limit: 512 * 1024,
    summary: `Inert capture of the chart on a cozy.markets item page, read from the chart library's data (no picture): { item, charts: [{ lib: chartjs|highcharts|echarts|apexcharts|plotly|svg, title?, series: [{ name, points: [[x, y], ...] }] }] } (at most ${MAX_CHARTS} charts, ${MAX_SERIES} series, 1500 points each). The same points again are kept, not stored twice.`,
    body: s.object({ item: ID, charts: objects(MAX_CHARTS) }),
    handler: (req, res, c) => c.send(req, res, 200, fileCharts(c.db, c.body)),
  })
  .add({
    method: "GET", path: "/api/site/charts/plan",
    summary: "The items the extension job \"chart-data\" reads next (no chart stored in the last 7 days): { ids }, at most 200 (?limit=).",
    handler: (req, res, c) => c.send(req, res, 200, { ids: chartPlan(c.db, Number(c.url.searchParams.get("limit")) || 50) }),
  })
  .add({
    method: "GET", path: "/api/site/item/:id(\\d+)/charts",
    summary: "The chart series the hub holds for one item: { item, charts: [{ key, lib, title, captured_at, series: [{ name, n, points }] }] }.",
    handler: (req, res, c) => { const id = Number(c.params.id); return c.send(req, res, 200, { item: id, charts: itemCharts(c.db, id) }); },
  })
  .add({
    method: "POST", path: "/api/site/deals", limit: 128 * 1024,
    summary: `Inert capture of the deals page (no seller): { rows: [{ item, price, usual, pct_below, channel, room, tags }] } (at most ${MAX_DEALS}).`,
    body: s.object({ rows: objects(MAX_DEALS) }),
    handler: (req, res, c) => c.send(req, res, 200, fileDeals(c.db, c.body)),
  })
  .add({
    method: "POST", path: "/api/site/shop", limit: 128 * 1024,
    summary: `Inert capture of one shop page's stock (no shop title, owner or key): { channel, room, rows: [{ item, qty, price, fm }] } (at most ${MAX_SHOP_ROWS}).`,
    body: s.object({ channel: s.optional(s.int({ min: 0, max: 100 })), room: s.optional(s.int({ min: 0, max: 100 })), rows: objects(MAX_SHOP_ROWS) }),
    handler: (req, res, c) => c.send(req, res, 200, fileShop(c.db, c.body)),
  })
  .add({
    method: "POST", path: "/api/site/pulse", limit: 2048,
    summary: "The market page's numbers for today: { listings, shops, sales, deals } (stored once per hour).",
    body: s.object({ listings: s.int({ min: 0, max: 1e12 }), shops: s.int({ min: 0, max: 1e12 }), sales: s.int({ min: 0, max: 1e12 }), deals: s.int({ min: 0, max: 1e12 }) }),
    handler: (req, res, c) => c.send(req, res, 200, filePulse(c.db, c.body)),
  })
  .add({
    method: "GET", path: "/api/site/item/:id(\\d+)",
    summary: "What the hub holds from the cozy.markets item page for one item: { item, sources, history, stock } (at most 200 sources, 400 days, 50 shop rows).",
    handler: (req, res, c) => { const id = Number(c.params.id); return c.send(req, res, 200, { item: id, sources: itemSources(c.db, id), history: itemHistory(c.db, id), stock: itemShopStock(c.db, id) }); },
  })
  .add({
    method: "GET", path: "/api/site/deals",
    summary: "The newest stored deals, newest first (at most 200; ?limit=), no seller.",
    handler: (req, res, c) => c.send(req, res, 200, { rows: recentDeals(c.db, Number(c.url.searchParams.get("limit")) || 50) }),
  })
  .add({
    method: "GET", path: "/api/item-identity/unresolved",
    summary: "E7d: items the identity layer could not place (state ambiguous or unresolved): { rows: [{ item_id, name, state, reason, candidates }] }, paged (?limit up to 500, ?offset). Read only; the owner decides in item-identity.json.",
    handler: (req, res, c) => c.send(req, res, 200, { rows: unresolvedQueue(c.db, { limit: Number(c.url.searchParams.get("limit")) || 100, offset: Number(c.url.searchParams.get("offset")) || 0 }) }),
  })
  .add({
    method: "GET", path: "/api/item-page/find",
    summary: "D6: the hub item id for a name (?name=, exact, case-insensitive; the item with a game id first): { id } or 404. Lets apps that only know a name link to the item page.",
    handler: (req, res, c) => {
      const name = String(c.url.searchParams.get("name") || "").slice(0, 120).trim();
      const r = name ? c.db.prepare("SELECT id FROM items WHERE name = ? COLLATE NOCASE ORDER BY (game_id IS NULL), id LIMIT 1").get(name) : null;
      return r ? c.send(req, res, 200, { id: r.id }) : c.send(req, res, 404, { error: "no such item" });
    },
  })
  .add({
    method: "GET", path: "/api/item-page/:id(\\d+)",
    summary: "D6: one page per item id: { item, game, stats, identity, sources, history, deals, stock }; sources, history and deals are paged ({ total, rows }; ?sources_limit, sources_offset, history_limit, history_offset, deals_limit, deals_offset). No seller or shop names.",
    handler: (req, res, c) => {
      const q = Object.fromEntries(c.url.searchParams);
      const page = itemPage(c.db, Number(c.params.id), q);
      return page ? c.send(req, res, 200, page) : c.send(req, res, 404, { error: "no such item" });
    },
  });
