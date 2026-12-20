// NX Ledger routes (ROADMAP D4, lib/nx-ledger.mjs): the stored daily price of every Cash item, the backfill plan, the capture the extension job posts, and the portfolio value per day.
import { BODY } from "./lib/body-shapes.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { RELEASE_DAY, MAX_DAYS_PER_CAPTURE, backfillPlan, fileHistory, itemDays, portfolioValue, snapshotToday } from "./lib/nx-ledger.mjs";

const DAY = s.string({ min: 10, max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ });
const objects = (max, min = 0) => s.array((v, p) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${p || "item"}: must be an object` }), { min, max });

export const ledgerRoutes = createRouteTable()
  .add({
    method: "GET", path: "/api/ledger/item/:id(\\d+)",
    summary: "The stored daily prices of one Cash item, oldest first (at most 400 days): { item, days: [{ day, price, source }] }.",
    handler: (req, res, c) => {
      const id = Number(c.params.id);
      const days = itemDays(c.db, id, { from: /^\d{4}-\d{2}-\d{2}$/.test(c.url.searchParams.get("from") || "") ? c.url.searchParams.get("from") : RELEASE_DAY });
      return c.send(req, res, 200, { item: id, days });
    },
  })
  .add({
    method: "GET", path: "/api/ledger/plan",
    summary: "The backfill plan: per Cash item the day ranges since release that have no stored price yet (never today, never a stored day). The extension job \"nx-history\" reads only these. At most 500 items, 8 ranges each.",
    handler: (req, res, c) => c.send(req, res, 200, backfillPlan(c.db)),
  })
  .add({
    method: "POST", path: "/api/ledger/capture", limit: 64 * 1024,
    summary: "Inert capture from the extension job \"nx-history\": { item?: hub id, game_id?: number, days: [{ day, price }] } for one Cash item (at most 400 days). Stored days are kept; bad days are counted as rejected; an unknown item is reported as unmatched, never guessed.",
    body: s.object({ item: s.optional(s.int({ min: 1, max: Number.MAX_SAFE_INTEGER })), game_id: s.optional(s.int({ min: 1, max: Number.MAX_SAFE_INTEGER })), days: objects(MAX_DAYS_PER_CAPTURE) }),
    handler: (req, res, c) => c.send(req, res, 200, fileHistory(c.db, c.body)),
  })
  .add({
    method: "POST", path: "/api/ledger/value", limit: 32 * 1024,
    summary: "Your holdings valued per stored day: { holdings: [{ name, qty, since? }] } (at most 300) gives { first, last, series: [{ day, value, items }], unmatched }.",
    body: s.object({ holdings: s.array(s.object({ name: s.string({ min: 1, max: 200 }), qty: s.number({ min: 0, max: 1e9 }), since: s.optional(DAY) }), { min: 1, max: 300 }) }),
    handler: (req, res, c) => c.send(req, res, 200, portfolioValue(c.db, c.body.holdings)),
  })
  .add({
    method: "POST", path: "/api/ledger/snapshot", body: BODY["/api/ledger/snapshot"], limit: 1024,
    summary: "Take today's snapshot now (it also runs hourly): adds only the items that have no row for today.",
    handler: (req, res, c) => c.send(req, res, 200, snapshotToday(c.db)),
  });
