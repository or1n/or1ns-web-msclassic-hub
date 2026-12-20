// Market write routes (POST).
import { BODY } from "./lib/body-shapes.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { txBegin, txCommit, txRollback } from "./lib/sql.mjs";
import { canonicalId, knownItemId, skipUnknown, upsertItems, createJob, upsertItemStats } from "./lib/db.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { jobOpenUrl, addMeowdbMissing } from "./routes-market-lib.mjs";

export const marketPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 512 * 1024, path: "/api/jobs", body: BODY["/api/jobs"], summary: "Jobs", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body;
      if (!body || !body.kind) return send(req, res, 400, { error: "kind required" });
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
      const ins = db.prepare("INSERT OR IGNORE INTO sales (item_id, sold_at, price, qty, shop, shop_title, channel, room, map_name, stats_json, captured_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      let n = 0; const now = new Date().toISOString();
      txBegin(db);
      try { for (const s of b.rows) { if (!s.sold_at || !(s.price > 0)) continue; const sig = [s.sold_at, s.price, s.shop, s.channel, s.room].join("|"); n += Number(ins.run(id, String(s.sold_at), Math.round(s.price), s.qty ?? 1, s.shop ?? null, s.shop_title ?? null, s.channel ?? null, s.room ?? null, s.map_name ?? null, s.stats ? JSON.stringify(s.stats) : null, now, sig).changes); } txCommit(db); } catch (e) { txRollback(db); throw e; }
      return send(req, res, 200, { ok: true, added: n });
  } })
  .add({ method: "POST", limit: 64 * 1024, path: "/api/market-snapshot", body: BODY["/api/market-snapshot"], summary: "Read /api/market-snapshot", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      const s = b?.stats;
      if (!Number.isInteger(Number(b?.item_id)) || !s) return send(req, res, 400, { error: "item_id and stats required" });
      const id = knownItemId(db, b.item_id);
      if (id == null) { skipUnknown("market-snapshot"); return send(req, res, 200, { ok: true, skipped: "unknown item" }); }
      db.prepare("INSERT INTO market_snapshots (item_id, captured_at, source, listed, low, p25, median, high, last_price, sold, sold_median, last_sold, day_listed, day_listed_avg, day_sold, day_sold_avg, day_volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, new Date().toISOString(), b.source || "cozy.markets", s.count ?? null, s.low ?? null, s.p25 ?? null, s.median ?? null, s.high ?? null, s.last ?? null, s.sold ?? null, s.sold_median ?? null, s.last_sold ?? null, s.day_listed ?? null, s.day_listed_avg ?? null, s.day_sold ?? null, s.day_sold_avg ?? null, s.day_volume ?? null);
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 64 * 1024, path: "/api/icons/resolve", body: BODY["/api/icons/resolve"], summary: "Fill in the game id and picture of items that have none (from maplestory.io, saved locally). Body: { limit, item_id }.", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const b = c.body ?? {};
      const { resolveIcons } = await import("./lib/icons.mjs");
      const opts = { limit: Math.min(Number(b?.limit) || 150, 6000), only: Number(b?.item_id) || null, ids: Array.isArray(b?.ids) ? b.ids : null };
      if (b?.stream) {
        // one JSON line per item as it finishes, then the summary: the page shows "n of N" live
        res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
        const sum = await resolveIcons(db, DATA, { ...opts, onItem: (x) => res.write(JSON.stringify(x) + "\n") });
        res.end(JSON.stringify({ summary: sum }) + "\n");
        return true;
      }
      return send(req, res, 200, await resolveIcons(db, DATA, opts));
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
      db.prepare("INSERT INTO meso_prices (source, server, currency, per_1k, sort, url, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(String(b.source || "g2g.com").slice(0, 40), String(b.server || "").slice(0, 40), b.currency, Number(b.per_1k), String(b.sort || "").slice(0, 30), String(b.url || "").slice(0, 300), b.captured_at || new Date().toISOString());
      return send(req, res, 200, { ok: true });
  } });
