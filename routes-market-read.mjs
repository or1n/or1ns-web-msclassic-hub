// Market read routes (GET).
import { fillFromGame, fillOne } from "./lib/game-pictures.mjs";
import { notSuspectSql } from "./lib/price-check.mjs";
import { median, quantile } from "./lib/stats.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { oneOf } from "./lib/sql-ident.mjs";
import { cols } from "./lib/fields.mjs";
import { pageParams, pageOf, cursorAt, paged } from "../../../shared/node/paging.mjs";

/** Fields /api/listings may return per listing (declared once; ?fields= narrows). */
export const LISTING_FIELDS = ["sig", "price", "slots", "stock", "listed_at", "vs_fm", "channel", "room", "shop", "shop_title", "map_name", "was", "stats"];
import { hiddenIds } from "./lib/availability.mjs";
import { notFlaggedSql } from "./lib/listing-flags.mjs";
import { huntOneStat } from "./lib/hunt-compat.mjs";
import { parseRules } from "./lib/hunt-stats.mjs";
import { placeOf } from "./routes-hubdb.mjs";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { readFile } from "node:fs/promises";
import { latestPriceList, knownItemId, listJobs, itemStatsFor, itemStatsForRows } from "./lib/db.mjs";
import { getPrefs } from "./lib/prefs-file.mjs";
import { ownIconFor } from "./lib/own-icons.mjs";
import { infEntry, infBest, calEntry, PREF_KEYS } from "./routes-market-lib.mjs";

import { compassMath } from "./formulas/math/compass.mjs";
import { labMath } from "./formulas/math/lab.mjs";
import { sinMath } from "./formulas/math/sin.mjs";
import { nxMath } from "./formulas/math/nx.mjs";

/** Panel id to a builder returning plain data; the live figures come from the same cached builds as /api/inflation and /api/market-calibration. */
const MATH_PANELS = {
  compass: (db, DATA) => compassMath(infEntry(db, DATA).value),
  lab: (db) => labMath(calEntry(db).value),
  sin: () => sinMath(),
  nx: (db, DATA) => nxMath(infBest(db, DATA).value),
};

export const marketGetRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/prices/list", summary: "Read /api/prices/list", handler: async (req, res, c) => {
    const { send, DATA, db, url } = c;
      const q = url.searchParams;
      const hideSet = new Set(q.get("all") === "1" ? [] : hiddenIds(db, DATA, placeOf)), all = latestPriceList(db, { source: q.get("source") || "cozy.markets", category: q.get("category"), crate: q.get("crate"), sub: q.get("sub") }), loopback = isHost(clientAddress(req));
      const pg = pageOf(all.items.filter((r) => !hideSet.has(r.id)), pageParams(url, { loopback, defaultLimit: 1000, maxLoopback: 5000 }), { budgetBytes: loopback ? 4 * 1024 * 1024 : 256 * 1024 });
      return send(req, res, 200, { ...all, items: pg.items, total: pg.total, next_cursor: pg.next_cursor });   // count stays the size of the whole list
  } })
  .add({ method: "GET", path: "/api/jobs", summary: "Read /api/jobs", handler: async (req, res, c) => {
    const { send, db, url } = c;
      return send(req, res, 200, { jobs: listJobs(db, { status: url.searchParams.get("status"), limit: Math.max(1, Math.min(Number(url.searchParams.get("limit")) || 30, 200)) }) });
  } })
  .add({ method: "GET", path: "/api/icons/meowdb-needed", summary: "game ids whose picture is not MSClassic's own yet (taken from maplestory.io, or a meowdb link not kept here)", handler: async (req, res, c) => {
    const { send, db } = c;
      // use items (2xxxxxx: potions, buffs, scrolls) first: the apps show them most
      const rows = db.prepare("SELECT DISTINCT game_id FROM items WHERE game_id IS NOT NULL AND (icon_url IS NULL OR icon_url NOT LIKE '/data/icons/meowdb/%') AND (icon_source IS NULL OR icon_source NOT LIKE 'cozy%') ORDER BY (game_id / 1000000 = 2) DESC, game_id").all();
      // skip ids already saved on disk and ids meowdb does not have (remembered in _missing.json), so each run moves on
      const { readdir, readFile: rfI } = await import("node:fs/promises");
      const dir = new URL("./data/icons/meowdb/", import.meta.url);
      const have = new Set((await readdir(dir).catch(() => [])).map((f) => Number(f.replace(/\.png$/, ""))));
      let miss = []; try { miss = JSON.parse(await rfI(new URL("_missing.json", dir), "utf8")); } catch { /* none yet */ }
      const skip = new Set([...have, ...miss.map(Number)]);
      const ids = rows.map((r) => r.game_id).filter((g) => !skip.has(Number(g)));
      return send(req, res, 200, { ids, saved: have.size, missing: miss.length });
  } })
  .add({ method: "GET", path: "/api/icon", summary: "One address for any game picture: /api/icon?src=<url> sends the MSClassic copy saved in the hub when there is one (skills: data/icons/skills, items: data/icons/meowdb), else the original address. Mapl", handler: async (req, res, c) => {
    const { send, url } = c;
      const { access } = await import("node:fs/promises"); const src = String(url.searchParams.get("src") || "");
      const sk = src.match(/classes\/icons\/(\d+)\.png/), it = src.match(/(?:icons\/(?:maplestory|meowdb|game)\/|cdn\.meowdb\.com\/icons\/|\/item\/)(\d{7})/);
      // the game extract first, then the hub's own saved copies; never another site
      const own = ownIconFor(src);
      for (const local of [typeof own === "string" && own, sk && `/data/icons/skills/${sk[1]}.png`, it && `/data/icons/meowdb/${it[1]}.png`, it && `/data/icons/maplestory/${it[1]}.png`].filter(Boolean)) {
        try { await access(new URL("." + local, import.meta.url)); res.writeHead(302, { Location: local, "Cache-Control": "no-cache" }); return res.end(); } catch { /* not saved */ }
      }
      if (/^\/(data|shared)\//.test(src) && !src.includes(String.fromCharCode(92))) { res.writeHead(302, { Location: src }); return res.end(); }   // an address on this hub
      return send(req, res, 404, { error: "no picture" });
  } })
  .add({ method: "GET", path: "/api/icons/missing", summary: "Read /api/icons/missing", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const rows = db.prepare("SELECT id FROM items WHERE icon_url IS NULL ORDER BY id LIMIT ?").all(Math.max(1, Math.min(Number(url.searchParams.get("limit")) || 100, 1000)));
      return send(req, res, 200, { ids: rows.map((r) => r.id) });
  } })
  .add({ method: "GET", path: "/api/item-stats", summary: "Item stats by name", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const names = (url.searchParams.get("names") || "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 300);
      return send(req, res, 200, { stats: itemStatsFor(db, names) });
  } })
  .add({ method: "GET", path: "/api/equip", summary: "Equipment for a slot: items in the database with their stats, price and icon, ready for a picker.", handler: async (req, res, c) => {
    const { send, DATA, db, url } = c;
      const category = url.searchParams.get("category");
      let rows = category
        // the site's own sub-category wins (Dark Pilfer is saved under "Equip" and Dark Cleave under "Claw", but both say Hat / Gloves on the site)
        ? db.prepare("SELECT id, name, category, site_sub, usual, lowest, icon_url, level, last_scanned, job, game_id FROM items WHERE (site_sub = ? OR ((site_sub IS NULL OR site_sub = '') AND category = ?)) AND COALESCE(site_category, '') <> 'Cash' ORDER BY name").all(category, category)
        : db.prepare("SELECT id, name, category, site_sub, usual, lowest, icon_url, level, last_scanned, job, game_id FROM items WHERE category NOT IN ('Use','Etc','Setup','Cash','Scrolls','Other') AND COALESCE(site_category, '') <> 'Cash' ORDER BY name").all();   // cash equips cannot be scrolled
      rows = fillFromGame(db, rows);
      const stats = itemStatsForRows(db, rows);
      const hideSet = new Set(url.searchParams.get("all") === "1" ? [] : hiddenIds(db, DATA, placeOf)), loopback = isHost(clientAddress(req)), want = (url.searchParams.get("fields") || "").split(",").map((f) => f.trim()).filter((f) => /^[a-z_]+$/.test(f)), slim = (o) => (want.length ? Object.fromEntries(want.filter((f) => f in o).map((f) => [f, o[f]]).concat([["id", o.id]])) : o), pg = pageOf(rows.filter((r) => !hideSet.has(r.id)).map((r) => slim({ ...r, stats: stats.get(r.id) || {} })), pageParams(url, { loopback, defaultLimit: 1000, maxLoopback: 5000 }), { budgetBytes: loopback ? 4 * 1024 * 1024 : 256 * 1024 });
      return send(req, res, 200, { items: pg.items, total: pg.total, next_cursor: pg.next_cursor });
  } })
  .add({ method: "GET", path: "/api/prefs", summary: "Read /api/prefs", handler: async (req, res, c) => {
    const { send, url } = c;
      const keys = (url.searchParams.get("keys") || "").split(",").filter((k) => PREF_KEYS.has(k));
      return send(req, res, 200, { prefs: getPrefs(keys) });
  } })
  .add({ method: "GET", path: "/api/hunt", summary: "Re-filter saved scans without scanning again: cheapest listings with at least +min of a stat.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const q = url.searchParams;
      if (!q.get("category")) return send(req, res, 400, { error: "category required (and stat, or stats=luk>=5,dex<=3 with match=all|any; none means every listing)" });
      const rules = parseRules(q.get("stats"));
      // the same engine as the extension's Hunt tab (lib/hunt-stats.mjs), one stat in this form
      return send(req, res, 200, huntOneStat(db, { minSlots: q.get("slots") ? Number(q.get("slots")) : null, cleanOnly: q.get("clean") === "1", category: q.get("category"), stat: q.get("stat"), min: Number(q.get("min") ?? 1), rules, match: q.get("match") === "any" ? "any" : "all", within: q.get("within") ? Number(q.get("within")) : null, maxLevel: (q.get("maxlevel") || q.get("maxLevel")) ? Number(q.get("maxlevel") || q.get("maxLevel")) : null, limit: Math.min(Number(q.get("limit")) || 50, 5000), sort: q.get("sort") || "price", job: q.get("job") || null }));
  } })
  .add({ method: "GET", path: "/api/items/lookup", summary: "Items by exact name (case-insensitive), with their newest usual price: for pages that know items by name.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const names = (url.searchParams.get("names") || "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 200);
      if (!names.length) return send(req, res, 400, { error: "names=a|b|c required" });
      const rows = db.prepare(`SELECT id, name, category, usual, lowest, icon_url, level, last_scanned FROM items WHERE LOWER(name) IN (${names.map(() => "?").join(",")})`).all(...names.map((n) => n.toLowerCase()));
      return send(req, res, 200, { items: fillFromGame(db, rows) });
  } })
  .add({ method: "GET", path: "/api/price-by-stat", summary: "Price tiers of one item by a stat (for example Steel Slain by W.ATT), from its newest scan: rows of { value, slots, count, min, p25, median } where slots is the upgrade slots left.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const asked = Number(url.searchParams.get("item_id")), id = knownItemId(db, asked) ?? asked, stat = url.searchParams.get("stat");
      if (!id || !stat) return send(req, res, 400, { error: "item_id and stat required" });
      const scan = db.prepare("SELECT id, captured_at, window_label FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id);
      if (!scan) return send(req, res, 200, { item_id: id, stat, scan: null, rows: [] });
      const groups = new Map();
      for (const l of db.prepare(`SELECT l.price, l.slots, l.stats_json FROM listings l WHERE l.scan_id = ? AND ${notFlaggedSql("l")}`).all(scan.id)) {
        const st = l.stats_json ? JSON.parse(l.stats_json) : {};
        if (!Number.isFinite(st[stat])) continue;
        const slots = l.slots ?? st.slots ?? null;
        const key = st[stat] + "|" + slots;
        (groups.get(key) || groups.set(key, { value: st[stat], slots, prices: [] }).get(key)).prices.push(l.price);
      }
      const q = quantile;
      const rows = [...groups.values()].map((g) => ({ value: g.value, slots: g.slots, count: g.prices.length, min: Math.min(...g.prices), p25: Math.round(q(g.prices, 0.25)), median: Math.round(q(g.prices, 0.5)) })).sort((a, b) => a.value - b.value || (a.slots ?? 99) - (b.slots ?? 99));
      return send(req, res, 200, { item_id: id, stat, scan, rows });
  } })
  .add({ method: "GET", path: "/api/listings", summary: "Newest scan's listings of one item, with stats: what Scroll Lab prices states from.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const asked = Number(url.searchParams.get("item_id")), id = knownItemId(db, asked) ?? asked;
      if (!id) return send(req, res, 400, { error: "item_id required" });
      const scan = db.prepare("SELECT id, captured_at, window_label, window_seconds FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id);
      const item = fillOne(db, db.prepare("SELECT id, name, level, usual, icon_url, site_sub, game_id FROM items WHERE id = ?").get(id));
      if (!scan) return send(req, res, 200, { item, scan: null, listings: [] });
      const listings = db.prepare("SELECT price, slots, max_slots, stats_json, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was FROM listings WHERE scan_id = ? AND price > 0 ORDER BY price").all(scan.id)
        .map((l) => ({ price: l.price, slots: l.slots, stock: l.stock, listed_at: l.listed_at, vs_fm: l.vs_fm, channel: l.channel, room: l.room, shop: l.shop, shop_title: l.shop_title, map_name: l.map_name, was: l.was, stats: l.stats_json ? JSON.parse(l.stats_json) : {} }));
      // listings you marked unavailable stay out, even when a later scan brings the same one back
      const sigOf = (l) => `${l.price}|${l.listed_at}|${l.channel}|${l.room}`;
      const flags = new Map(db.prepare("SELECT sig, reason, flagged_at, detail_json FROM listing_flags WHERE item_id = ?").all(id).map((f) => [f.sig, f]));
      const kept = [], removed = [];
      for (const l of listings) { const f = flags.get(sigOf(l)); if (f) removed.push({ ...l, sig: sigOf(l), reason: f.reason, flagged_at: f.flagged_at }); else kept.push({ ...l, sig: sigOf(l) }); }
      const pg = paged(kept, url, { loopback: isHost(clientAddress(req)), declared: LISTING_FIELDS, key: "sig", defaultLimit: 500, maxLoopback: 5000, maxRemote: 200 });
      return send(req, res, 200, { item, scan, listings: pg.items, total: pg.total, next_cursor: pg.next_cursor, removed: removed.slice(0, 500) });
  } })
  .add({ method: "GET", path: "/api/item-icons", summary: "Icon address per item name: { icons: { name: url } } (small: for pages that only need pictures).", handler: async (req, res, c) => {
    const { send, db } = c;
      const icons = {};
      for (const r of db.prepare("SELECT name, icon_url FROM items WHERE icon_url IS NOT NULL").all()) icons[r.name] = r.icon_url;
      return send(req, res, 200, { icons });
  } })
  .add({ method: "GET", path: "/api/history", summary: "The history of one item: market snapshots over time and the sales seen.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const asked = Number(url.searchParams.get("item_id")), id = knownItemId(db, asked) ?? asked;
      if (!Number.isInteger(id)) return send(req, res, 400, { error: "item_id required" });
      const limit = Math.max(1, Math.min(Number(url.searchParams.get("limit")) || 500, 5000));
      const snaps = db.prepare(`SELECT ${cols("market_snapshots")} FROM market_snapshots WHERE item_id = ? ORDER BY captured_at DESC LIMIT ?`).all(id, limit).reverse();
      const sales = db.prepare("SELECT sold_at, price, qty, shop, shop_title, channel, room, map_name, stats_json FROM sales WHERE item_id = ? ORDER BY sold_at DESC LIMIT ?").all(id, limit).map((x) => ({ ...x, stats: x.stats_json ? JSON.parse(x.stats_json) : {} }));
      return send(req, res, 200, { item_id: id, snapshots: snaps, sales });
  } })
  .add({ method: "GET", path: "/api/inflation", summary: "Price over time for several items by name (cozy.markets and meso.watch together): one point a day, the median of the day's sales or snapshots. What the sales and the listings say about the market: sol", handler: async (req, res, c) => {
    const { send, DATA, db, url } = c;
      const e = url.searchParams.get("best") === "1" ? infBest(db, DATA, url.searchParams.get("refresh") === "1") : infEntry(db, DATA, url.searchParams.get("refresh") === "1");
      return send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } })
  .add({ method: "GET", path: "/api/forecast", summary: "The look-alike forecast for a few items (by id or name), from the same build as /api/inflation: for apps that show one column of it (NX Portfolio, Sin Builder, Scroll Lab). Each: call (buy/hold/sell) ", handler: async (req, res, c) => {
    const { send, DATA, db, url } = c;
      const INF = { data: infEntry(db, DATA).value };
      const ids = new Set(String(url.searchParams.get("ids") || "").split(",").map(Number).filter(Boolean));
      const names = new Set(String(url.searchParams.get("names") || "").split("|").map((n) => n.trim().toLowerCase()).filter(Boolean));
      const pick = (o) => ({ id: o.id, name: o.name, price: o.price, call: o.call30?.call || null, why: o.call30?.why || null, f30: o.f30 ?? null, lo: o.f30lo ?? null, hi: o.f30hi ?? null, gain30Pct: o.gain30Pct ?? null, perDay: o.rate?.day ?? null, perHour: o.rate?.hour ?? null, up: o.analog?.up ?? null, n: o.analog?.n ?? 0, extreme: !!o.extreme });
      const all = url.searchParams.get("all") === "1";
      const items = (INF.data.items || []).filter((o) => all || ids.has(o.id) || names.has(String(o.name).toLowerCase())).map(pick);
      return send(req, res, 200, { at: INF.data.updated ?? null, horizon: 30, items });
  } })
  .add({ method: "GET", path: "/api/math-panel/:id", summary: "A Math and logic panel as data ({ intro, sections }); the live numbers are filled in on the server", handler: async (req, res, c) => {
    const { send, DATA, db, params } = c;
    const id = String(params.id);
    if (!Object.hasOwn(MATH_PANELS, id)) return send(req, res, 404, { error: "unknown panel" });
    return send(req, res, 200, MATH_PANELS[id](db, DATA));
  } })
  .add({ method: "GET", path: "/api/market-calibration", summary: "Read /api/market-calibration", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const e = calEntry(db, url.searchParams.get("refresh") === "1");
      // slim views: ?view=priors, or ?item_id=1,2 (those items plus the priors)
      const only = String(url.searchParams.get("item_id") || "").split(",").map(Number).filter(Boolean).slice(0, 200);
      if (only.length || url.searchParams.get("view") === "priors") {
        const { items, ...rest } = e.value;
        return send(req, res, 200, { ...rest, items: Object.fromEntries(only.filter((i) => items?.[i]).map((i) => [i, items[i]])) });
      }
      return send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } })
  .add({ method: "GET", path: "/api/history-batch", summary: "Read /api/history-batch", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const names = String(url.searchParams.get("names") || "").split("|").map((n) => n.trim()).filter(Boolean).slice(0, 200);
      const out = {};
      const sales = db.prepare(`SELECT substr(sold_at, 1, 10) AS d, price FROM sales WHERE item_id = ? AND ${notSuspectSql(db, "sales")} ORDER BY sold_at`);
      const snaps = db.prepare("SELECT d, price FROM (SELECT substr(captured_at, 1, 10) AS d, median AS price FROM market_snapshots WHERE item_id = ?1 AND median IS NOT NULL UNION ALL SELECT day AS d, median AS price FROM daily_prices WHERE item_id = ?1 AND median IS NOT NULL) ORDER BY d");
      for (const n of names) {
        const it = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) LIMIT 1").get(n === "White Bandage" ? "White Bandage (Alt)" : n); if (!it) continue;
        const days = new Map();
        for (const r of [...sales.all(it.id), ...snaps.all(it.id)]) { if (!days.has(r.d)) days.set(r.d, []); days.get(r.d).push(r.price); }
        out[n] = [...days.entries()].sort().map(([d, a]) => { a.sort((x, y) => x - y); return { t: d, price: median(a), n: a.length }; });
      }
      return send(req, res, 200, { series: out });
  } })
  .add({ method: "GET", path: "/api/scanned-items", summary: "Equips that have a saved scan (so Scroll Lab can offer them).", handler: async (req, res, c) => {
    const { send, db, url } = c;
      // paged: ?limit= (default 500, at most 5000) and ?offset= (or ?cursor=)
      const asked = Math.trunc(Number(url.searchParams.get("limit"))), limit = Math.max(1, Math.min(Number.isFinite(asked) && asked > 0 ? asked : 500, 5000));
      const { offset } = pageParams(url, { loopback: true });
      const WHERE = "(i.site_category = 'Equip' OR i.site_sub IS NOT NULL)";
      const total = db.prepare(`SELECT COUNT(*) n FROM items i WHERE ${oneOf(WHERE, [WHERE])} AND EXISTS (SELECT 1 FROM scans WHERE item_id = i.id)`).get().n;
      const rows = db.prepare(`SELECT i.id, i.name, i.level, i.job, i.site_sub, i.icon_url, i.usual, s.captured_at, s.listing_count
        FROM items i JOIN scans s ON s.id = (SELECT id FROM scans WHERE item_id = i.id ORDER BY captured_at DESC, id DESC LIMIT 1) WHERE ${oneOf(WHERE, [WHERE])} ORDER BY i.name, i.id LIMIT ? OFFSET ?`).all(limit, offset);
      return send(req, res, 200, { items: fillFromGame(db, rows), total, next_cursor: offset + rows.length < total ? cursorAt(offset + rows.length) : null });
  } })
  .add({ method: "GET", path: "/api/meso-prices", summary: "Read /api/meso-prices", handler: async (req, res, c) => {
    const { send, db, url } = c;
      // history: one row per day and currency (the last read of that day), newest first, so many reads a day never push older days out
      const loopback = isHost(clientAddress(req)), p = pageParams(url, { loopback, defaultLimit: 1000, maxLoopback: 5000 });
      const total = db.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM meso_prices GROUP BY substr(captured_at, 1, 10), currency)").get().n;
      const rows = db.prepare(`SELECT currency, per_1k, captured_at FROM (SELECT currency, per_1k, captured_at, id, ROW_NUMBER() OVER (PARTITION BY substr(captured_at, 1, 10), currency ORDER BY captured_at DESC, id DESC) AS n FROM meso_prices)
        WHERE n = 1 ORDER BY captured_at DESC, id DESC LIMIT ? OFFSET ?`).all(p.limit, p.offset), pg = pageOf(rows, { limit: p.limit, offset: 0 }, { budgetBytes: loopback ? 4 * 1024 * 1024 : 256 * 1024 }), next = p.offset + pg.items.length;
      return send(req, res, 200, { latest: db.prepare(`SELECT ${cols("meso_prices", "m")} FROM meso_prices m WHERE m.id IN (SELECT MAX(id) FROM meso_prices GROUP BY currency, server) ORDER BY currency`).all(), history: pg.items, total, next_cursor: next < total ? cursorAt(next) : null });
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
