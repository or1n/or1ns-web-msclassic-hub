// Market write routes (POST).
import { cardsToRead } from "./lib/game-facts.mjs";
import { BODY } from "./lib/body-shapes.mjs";
import { fileSales } from "./lib/facts.mjs";
import { priceOf } from "./lib/price-check.mjs";
import { recordPoll } from "./lib/item-poll.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { txBegin, txCommit, txRollback } from "./lib/sql.mjs";
import { canonicalId, knownItemId, skipUnknown, upsertItems, createJob, upsertItemStats } from "./lib/db.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { cozyIds } from "./lib/cozy-ids.mjs";
import { jobOpenUrl, addMeowdbMissing } from "./routes-market-lib.mjs";

export const marketPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 512 * 1024, path: "/api/jobs", body: BODY["/api/jobs"], summary: "Jobs", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body;
      if (!body || !body.kind) return send(req, res, 400, { error: "kind required" });
      // a sales-history job only asks cozy.markets for ids it has (hub-numbered game items are left out)
      if (body.kind === "cozy-history" && Array.isArray(body.params?.ids)) {
        const ids = cozyIds(db, body.params.ids);
        if (!ids.length) return send(req, res, 400, { error: "none of these items is on cozy.markets" });
        body.params = { ...body.params, ids };
      }
      // a card is read only for its drop table (names, type, level, class and stats come from the game files)
      if (body.kind === "card-scan" && Array.isArray(body.params?.meowdb_ids) && !body.params.force) {
        const mids = cardsToRead(db, body.params.meowdb_ids);
        if (!mids.length) return send(req, res, 400, { error: "nothing to read: the drop tables are already saved, and Cash Shop items have none" });
        body.params = { ...body.params, meowdb_ids: mids };
      }
      // Check the page first: a job nobody may open is never stored.
      let allowed = null;
      try { allowed = jobOpenUrl({ id: "0000000000", kind: body.kind, params: body.params }); } catch { allowed = null; }
      if (!allowed) return send(req, res, 400, { error: "this job has no allowed page to open (only https cozy.markets, meso.watch, meowdb.com)" });
      const job = createJob(db, { kind: body.kind, params: body.params, returnUrl: body.return_url, createdBy: body.created_by });
      return send(req, res, 200, { job, open_url: jobOpenUrl(job) });
  } })
  .add({ method: "POST", limit: 1024 * 1024, path: "/api/icons/meowdb-miss", body: BODY["/api/icons/meowdb-miss"], summary: "ids cdn.meowdb.com has no icon for: { ids: [..] } added to data/icons/meowdb/_missing.json", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const b = c.body;
      return send(req, res, 200, { ok: true, missing: await addMeowdbMissing(DATA, Array.isArray(b?.ids) ? b.ids.slice(0, 2000) : []) });
  } })
  .add({ method: "POST", limit: 4 * 1024 * 1024, path: "/api/item-stats", body: BODY["/api/item-stats"], summary: "Read /api/item-stats", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body;
      if (!body || !Array.isArray(body.items)) return send(req, res, 400, { error: "expected { items: [{ name, source, stats }] }" });
      for (const it of body.items) if (it.name && it.stats) upsertItemStats(db, { name: it.name, source: it.source || "manual", status: it.status, capturedAt: it.captured_at, stats: it.stats });
      return send(req, res, 200, { ok: true, count: body.items.length });
  } })
  .add({ method: "POST", limit: 256 * 1024, path: "/api/item-detail", body: BODY["/api/item-detail"], summary: "Base stats, level, stat ranges and the game's item id for one item (from the site's item data).", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body;
      if (!body || !Number.isInteger(Number(body.id))) return send(req, res, 400, { error: "id required" });
      const id = canonicalId(db, Number(body.id));   // a merged id writes to the item it became
      upsertItems(db, [{ id, name: body.name, level: body.level ?? null, site_category: body.type ?? null, site_sub: body.subtype ?? null }]);
      // one item per game id: written only when no other item holds it (the hub links the rest at start, lib/game-link.mjs)
      if (body.game_id) db.prepare("UPDATE items SET game_id = ? WHERE id = ? AND game_id IS NULL AND NOT EXISTS (SELECT 1 FROM items WHERE game_id = ?)").run(Number(body.game_id), id, Number(body.game_id));
      const stats = {};
      for (const [k, v] of Object.entries(body.base_stats || {})) if (Number.isFinite(v)) stats[k === "price" ? "npc_price" : k] = v;
      if (body.level != null) stats.req_level = body.level;
      for (const [k, v] of Object.entries(body.stat_ranges || {})) if (Array.isArray(v)) { stats["range_" + k + "_min"] = v[0]; stats["range_" + k + "_max"] = v[1]; }
      if (body.name && Object.keys(stats).length) upsertItemStats(db, { name: body.name, source: "cozy.markets", status: "site data", capturedAt: body.captured_at, stats, itemId: id });   // by item id when the name is shared
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/sales", body: BODY["/api/sales"], summary: "Mark a listing unavailable (gone, sold, fake) or bring it back. Sales seen on the market (one row per sale; the same sale is never stored twice) and the market's daily numbers per item.", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      if (!Number.isInteger(Number(b?.item_id)) || !Array.isArray(b.rows)) return send(req, res, 400, { error: "item_id and rows required" });
      const id = knownItemId(db, b.item_id);
      if (id == null) { skipUnknown("sales", b.rows.length); return send(req, res, 200, { ok: true, added: 0, skipped: b.rows.length, reason: "unknown item" }); }
      let r; txBegin(db);
      try {
        r = fileSales(db, id, b.rows.map((x) => (x && typeof x === "object" ? { ...x, stats_json: x.stats ? JSON.stringify(x.stats) : null } : x)), { site: "cozy.markets" });
        txCommit(db);
      } catch (e) { txRollback(db); throw e; }
      return send(req, res, 200, { ok: true, added: r.added, duplicate: r.duplicate, rejected: r.rejected, suspect: r.suspect });
  } })
  .add({ method: "POST", limit: 64 * 1024, path: "/api/market-snapshot", body: BODY["/api/market-snapshot"], summary: "Read /api/market-snapshot", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      const s = b?.stats;
      if (!Number.isInteger(Number(b?.item_id)) || !s) return send(req, res, 400, { error: "item_id and stats required" });
      const id = knownItemId(db, b.item_id);
      if (id == null) { skipUnknown("market-snapshot"); return send(req, res, 200, { ok: true, skipped: "unknown item" }); }
      for (const k of ["low", "p25", "median", "high", "last", "sold_median"]) if (s[k] != null && priceOf(s[k]) == null) s[k] = null;
      const prev = db.prepare("SELECT listed, low, p25, median, high, sold, day_volume FROM market_snapshots WHERE item_id = ? AND captured_at >= ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id, new Date(Date.now() - 10 * 60000).toISOString());
      const same = !!prev && [[prev.listed, s.count], [prev.low, s.low], [prev.p25, s.p25], [prev.median, s.median], [prev.high, s.high], [prev.sold, s.sold], [prev.day_volume, s.day_volume]].every(([x, y]) => (x ?? null) === (y ?? null));
      recordPoll(db, b.source || "cozy.markets", id, "snapshots", !same);
      if (same) return send(req, res, 200, { ok: true, duplicate: true });
      db.prepare("INSERT INTO market_snapshots (item_id, captured_at, source, listed, low, p25, median, high, last_price, sold, sold_median, last_sold, day_listed, day_listed_avg, day_sold, day_sold_avg, day_volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, new Date().toISOString(), b.source || "cozy.markets", s.count ?? null, s.low ?? null, s.p25 ?? null, s.median ?? null, s.high ?? null, s.last ?? null, s.sold ?? null, s.sold_median ?? null, s.last_sold ?? null, s.day_listed ?? null, s.day_listed_avg ?? null, s.day_sold ?? null, s.day_sold_avg ?? null, s.day_volume ?? null);
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 4 * 1024, path: "/api/items/relink", body: BODY["/api/items/relink"], summary: "The extension found an item's real cozy.markets id with the site's search: the hub's item moves to it (merged if it is there already).", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body, from = Number(b?.from), to = Number(b?.to);
      if (!(from > 0 && to > 0)) return send(req, res, 400, { error: "from and to required" });
      return send(req, res, 200, { ok: true, result: relinkItem(db, from, to) });
  } })
  .add({ method: "POST", limit: 1024 * 1024, path: "/api/item-places", body: BODY["/api/item-places"], summary: "Where each item sits in the game (category, sub category, class, level), as the site's own lists say: the central item database groups by it.", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      if (!Array.isArray(b?.rows)) return send(req, res, 400, { error: "rows required" });
      const up = db.prepare("UPDATE items SET site_category = COALESCE(?, site_category), site_sub = COALESCE(?, site_sub), job = COALESCE(?, job), level = COALESCE(?, level) WHERE id = ?");
      let n = 0; txBegin(db);
      try { for (const r of b.rows) if (Number.isInteger(Number(r.id))) n += Number(up.run(r.cat ?? null, r.sub ?? null, r.job ?? null, Number.isFinite(r.lvl) ? r.lvl : null, Number(r.id)).changes); txCommit(db); } catch (e) { txRollback(db); throw e; }
      return send(req, res, 200, { ok: true, updated: n });
  } })
  .add({ method: "POST", limit: 4 * 1024, path: "/api/meso-prices", body: BODY["/api/meso-prices"], summary: "Real-money price of 1000 mesos (g2g.com), newest per currency.", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      if (!b || !Number.isFinite(Number(b.per_1k)) || !/^[A-Z]{3}$/.test(b.currency || "")) return send(req, res, 400, { error: "per_1k and currency required" });
      const rate = Number(b.per_1k), src = String(b.source || "g2g.com").slice(0, 40);
      if (!(rate > 0) || rate > 1e6) return send(req, res, 400, { error: "per_1k out of range" });
      const at = Number.isFinite(Date.parse(b.captured_at)) ? new Date(b.captured_at).toISOString() : new Date().toISOString();
      const last = db.prepare("SELECT per_1k FROM meso_prices WHERE source = ? AND currency = ? AND captured_at >= ? AND captured_at <= ? ORDER BY captured_at DESC LIMIT 1").get(src, b.currency, new Date(Date.parse(at) - 10 * 60000).toISOString(), at);
      if (last && last.per_1k === rate) return send(req, res, 200, { ok: true, duplicate: true });
      db.prepare("INSERT INTO meso_prices (source, server, currency, per_1k, sort, url, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(String(b.source || "g2g.com").slice(0, 40), String(b.server || "").slice(0, 40), b.currency, Number(b.per_1k), String(b.sort || "").slice(0, 30), String(b.url || "").slice(0, 300), at);
      return send(req, res, 200, { ok: true });
  } });
