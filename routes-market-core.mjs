// Market routes: price lists, jobs, rate limits and the small write routes.
import { wornByGameId } from "./lib/classicrank.mjs";
import { recordRateLimit } from "./lib/rate-limits.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { flagListing, restoreListing } from "./lib/listing-flags.mjs";
import { mkdir } from "node:fs/promises";
import { knownItemId, skipUnknown, overview, saveExternalIds, externalIds } from "./lib/db.mjs";
import { memo } from "./lib/memo.mjs";
import { megaphoneFor, megaphoneAll, megaphoneHistory } from "./lib/megaphone.mjs";
import { marketByType } from "./lib/market-by-type.mjs";
import { scrollUsage } from "./lib/scroll-usage.mjs";
import { usageWithPictures } from "./lib/game-pictures.mjs";
import { variantData } from "./lib/variants-data.mjs";
import { scrollPrices } from "./lib/scroll-prices.mjs";
import { cashEntry, JSON_UTF8, isObj } from "./routes-market-lib.mjs";

export const marketRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/cash-insights", summary: "Cash Shop insights: worn (ClassicRank), totals listed and sold, volume, NX rate, crates, prediction and buy/hold/sell per item.", handler: (req, res, c) => { const e = cashEntry(c.db, c.DATA); c.send(req, res, 200, e.text, JSON_UTF8, e.pre); } })
  .add({ method: "GET", path: "/api/market-by-type", summary: "Market totals per item type.", handler: (req, res, c) => c.send(req, res, 200, { types: marketByType(c.db) }) })
  .add({ method: "GET", path: "/api/scroll-prices", summary: "Scroll prices.", handler: (req, res, c) => c.send(req, res, 200, scrollPrices(c.db)) })
  .add({ method: "GET", path: "/api/variants", summary: "Price variants of one item: ?item_id=, ?stat=, ?days= (default 30), ?obs=1.", handler: (req, res, c) => {
    const q = c.url.searchParams, id = Number(q.get("item_id")); if (!id) return c.send(req, res, 400, { error: "item_id required" });
    const d = variantData(c.db, id, { stat: q.get("stat") || null, days: Number(q.get("days")) || 30, withObs: q.get("obs") === "1" });
    return d ? c.send(req, res, 200, d) : c.send(req, res, 404, { error: "no such item" });
  } })
  .add({ method: "GET", path: "/api/scroll-usage", summary: "Scroll usage (cached 60 s).", handler: (req, res, c) => { const e = memo.get("scroll-usage", { ttl: 60000, volatile: ["at"] }, () => usageWithPictures(c.db, scrollUsage(c.db))); c.send(req, res, 200, e.text, JSON_UTF8, e.pre); } })
  .add({ method: "GET", path: "/api/worn", summary: "Worn counts per game id (ClassicRank).", handler: (req, res, c) => c.send(req, res, 200, { items: [...wornByGameId(c.db).values()] }) })
  .add({ method: "GET", path: "/api/megaphone/history", summary: "Megaphone price history: ?item_id=, ?days=.", handler: (req, res, c) => c.send(req, res, 200, { history: megaphoneHistory(c.db, c.url.searchParams.get("item_id"), c.url.searchParams.get("days")) }) })
  .add({ method: "GET", path: "/api/megaphone", summary: "Megaphone listings: ?name= for one item, else all.", handler: (req, res, c) => { const n = c.url.searchParams.get("name"); c.send(req, res, 200, n ? { item: megaphoneFor(c.db, n) } : { items: megaphoneAll(c.db) }); } })
  .add({ method: "GET", path: "/api/rate-limits", summary: "Rate limits the hub met in the last 24 hours and the 20 latest.", handler: (req, res, c) => {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    c.send(req, res, 200, { last24h: c.db.prepare("SELECT host, COUNT(*) n, MAX(at) last_at FROM rate_limits WHERE at > ? GROUP BY host").all(since), recent: c.db.prepare("SELECT host, path, kind, status, wait_ms, retry_after_ms, at, cleared_at FROM rate_limits ORDER BY id DESC LIMIT 20").all() });
  } })
  .add({ method: "GET", path: "/api/external-ids", summary: "Ids other sites use per source: ?source=, ?q=, ?limit= (up to 5000).", handler: (req, res, c) => { const q = c.url.searchParams; c.send(req, res, 200, { rows: externalIds(c.db, { source: q.get("source") || undefined, q: q.get("q") || undefined, limit: Math.max(1, Math.min(5000, Number(q.get("limit")) || 500)) }) }); } })
  .add({ method: "GET", path: "/api/overview", summary: "Overview counts.", handler: (req, res, c) => { const e = memo.get("overview", { ttl: 20000 }, () => overview(c.db)); c.send(req, res, 200, e.text, JSON_UTF8, e.pre); } });

/** Write routes on the route table: each has a size limit and a body check, so the handler gets a body of the right shape. */
export const marketWriteRoutes = createRouteTable()
  .add({ method: "POST", path: "/api/listing-flags", summary: "Flag or restore one listing: { item_id, sig, restore?, price?, reason?, detail? }.", limit: 256 * 1024,
    body: (/** @type {any} */ v) => (isObj(v) && Number.isInteger(Number(v.item_id)) && v.sig ? { ok: true, value: v } : { ok: false, error: "item_id and sig required" }),
    handler: (req, res, c) => {
      const b = /** @type {any} */ (c.body);
      if (b.restore) restoreListing(c.db, knownItemId(c.db, b.item_id) ?? Number(b.item_id), String(b.sig));
      else if (knownItemId(c.db, b.item_id) == null) { skipUnknown("listing-flags"); return c.send(req, res, 200, { ok: true, skipped: "unknown item" }); }
      else flagListing(c.db, { item_id: knownItemId(c.db, b.item_id), sig: String(b.sig), price: b.price, reason: b.reason, detail: b.detail });
      c.send(req, res, 200, { ok: true });
    } })
  .add({ method: "POST", path: "/api/ext-log", summary: "The extension's log lines: { lines: [{ msg, ... }] } (up to 2000), appended to data/logs/extension-<day>.jsonl.", limit: 4 * 1024 * 1024,
    body: (/** @type {any} */ v) => (isObj(v) && Array.isArray(v.lines) && v.lines.length ? { ok: true, value: v } : { ok: false, error: "lines required" }),
    handler: async (req, res, c) => {
      const { appendFile, mkdir } = await import("node:fs/promises");
      const lines = /** @type {any} */ (c.body).lines.slice(0, 2000);
      const dir = new URL("../../../data/logs/", import.meta.url); await mkdir(dir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10);
      await appendFile(new URL(`extension-${day}.jsonl`, dir), lines.map((/** @type {any} */ l) => JSON.stringify({ ...l, msg: String(l.msg ?? "").slice(0, 4000) })).join("\n") + "\n");
      c.send(req, res, 200, { ok: true, n: lines.length });
    } })
  .add({ method: "POST", path: "/api/rate-limits", summary: "Record a rate limit a site answered with: { host, path?, kind?, status?, wait_ms?, retry_after_ms?, at?, cleared_at?, ... }. cleared_at alone closes that host's open events.", limit: 4096,
    body: (/** @type {any} */ v) => (isObj(v) && typeof v.host === "string" ? { ok: true, value: v } : { ok: false, error: "host required" }),
    handler: (req, res, c) => {
      const b = /** @type {any} */ (c.body);
      c.send(req, res, 200, { ok: true, ...recordRateLimit(c.db, b) });
    } })
  .add({ method: "POST", path: "/api/external-ids", summary: "Ids another site uses for our items: { source, rows: [{ id, ... }] } (up to 100000 rows).", limit: 16 * 1024 * 1024,
    body: (/** @type {any} */ v) => (isObj(v) && /^[a-z0-9.-]{3,40}$/.test(v.source || "") && Array.isArray(v.rows) ? { ok: true, value: v } : { ok: false, error: "source and rows[] required" }),
    handler: (req, res, c) => {
      const body = /** @type {any} */ (c.body);
      const rows = body.rows.filter((/** @type {any} */ x) => x && x.id != null).slice(0, 100000);
      c.send(req, res, 200, { ok: true, saved: saveExternalIds(c.db, body.source, rows) });
    } });

/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
