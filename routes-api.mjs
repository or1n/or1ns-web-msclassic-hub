import { median } from "./lib/stats.mjs";
import { fillFromGame, fillOne } from "./lib/game-pictures.mjs";
import { cols, pickCols } from "./lib/fields.mjs";
import { needQueue } from "./lib/need-queue.mjs";
import { whereSql, andWhere } from "./lib/sql-ident.mjs";
import { itemRecord } from "./lib/item-record.mjs";
import { resolveItem } from "./lib/game-link.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { pageParams, pageOf, cursorAt } from "../../../shared/node/paging.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { placeOf } from "./routes-hubdb.mjs";
import { canonicalId } from "./lib/db.mjs";
import { gameNameSet } from "./lib/item-cleanup.mjs";
import { huntStats, parseRules } from "./lib/hunt-stats.mjs";
import { notFlaggedSql, listFlags } from "./lib/listing-flags.mjs";
import { clearRefused } from "./lib/game-watch.mjs";
import { availability, hiddenIds, setOverride } from "./lib/availability.mjs";
import { memo as needMemo } from "./lib/memo.mjs";
import { buildNeed, buildMarks, needVersion, SITES } from "./lib/need.mjs";
import { crateItemIds } from "./lib/catalog-crates.mjs";
import { describeGameVersion, rebuildGameVersion, gameVersionRev } from "./lib/game-version.mjs";
import { trackerRoutes } from "./routes-trackers.mjs";
import { sessionRoutes } from "../maple-watch/routes-watch-sessions.mjs";
import { hotkeyRoutes } from "../maple-watch/routes-hotkeys.mjs";
import { BODY } from "./lib/body-shapes.mjs";
import { sinRoutes } from "./routes-sin.mjs";
import { scrollRoutes } from "./routes-scroll.mjs";
import { tableRoutes } from "./routes-tables.mjs";
import { ledgerRoutes } from "./routes-ledger.mjs";
import { siteDataRoutes } from "./routes-sitedata.mjs";
import { wikiRoutes } from "./routes-wiki.mjs";
import { filterRoutes } from "./routes-filters.mjs";
import { indexFor, searchIndex } from "./lib/search-index.mjs";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";
// App-facing read API: every MSClassic web app and the extension read items, prices and categories from here.
// All answers come from the SQLite database (data/msclassic.db). Read-only except /api/shutdown (local only).
const STARTED = new Date().toISOString();


/** The small read routes, as a route table (G12): scripts/gen-api.mjs documents them. */
export const apiRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/version", summary: "Name, start time, pid and Node version of the hub.", handler: (req, res, c) => c.send(req, res, 200, { name: "msclassic-hub", started_at: STARTED, pid: process.pid, node: process.version }) })
  .add({ method: "POST", path: "/api/shutdown", body: BODY["/api/shutdown"], summary: "Stop the hub (needs the local write token when sent without an Origin).", limit: 1024, handler: (req, res, c) => { c.send(req, res, 200, { ok: true, stopping: true }); setTimeout(c.shutdown, 150); } })
  .add({ method: "GET", path: "/api/categories", summary: "Item categories with item counts and the last scan time.", handler: (req, res, c) => c.send(req, res, 200, { categories: c.db.prepare("SELECT category, COUNT(*) AS items, MAX(last_scanned) AS last_scanned FROM items GROUP BY category ORDER BY category").all() }) })
  .add({ method: "GET", path: "/api/prices", summary: "Usual and lowest price for up to 500 item ids (?ids=1,2,3).", handler: (req, res, c) => {
    const ids = (c.url.searchParams.get("ids") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
    if (!ids.length) return c.send(req, res, 400, { error: "ids=1,2,3 required" });
    const rows = c.db.prepare(`SELECT id, name, usual, lowest, last_scanned FROM items WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    return c.send(req, res, 200, { prices: rows });
  } })
  .add({ method: "GET", path: "/api/sources", summary: "The data sources the hub knows.", handler: (req, res, c) => c.send(req, res, 200, { sources: c.db.prepare(`SELECT ${cols("sources")} FROM sources ORDER BY name`).all() }) });

/** The two item routes, as route-table entries (G12, batch 1). */
apiRoutes
  .add({ method: "GET", path: "/api/items", summary: "Items: ?q= name or id, ?category=, ?site_category=, ?site_sub=, ?sort=name|id, ?fields=a,b, ?limit= (up to 20000 on this PC, 100 elsewhere) and ?cursor= (the answer has total and next_cursor).", handler: (req, res, c) => {
    const { db, send, url } = c;
      const q = (url.searchParams.get("q") || "").trim();
      const category = url.searchParams.get("category");
      const { limit, offset } = pageParams(url, { loopback: isHost(clientAddress(req)), defaultLimit: 200, maxLoopback: 20000 }), siteCat = url.searchParams.get("site_category"), siteSub = url.searchParams.get("site_sub");   // the NX reader needs every Cash item (2700+)
      const where = [], args = [];
      if (category) { where.push("category = ?"); args.push(category); }
      if (siteCat) { where.push("site_category = ?"); args.push(siteCat); }
      if (siteSub) { where.push("site_sub = ?"); args.push(siteSub.slice(0, 60)); }
      if (q) { where.push("(name LIKE ? ESCAPE '!' OR CAST(id AS TEXT) = ?)"); args.push(`%${q.replace(/[!%_]/g, (ch) => "!" + ch)}%`, q); }   // % and _ in a search are plain letters, never wildcards
      // items that are in the game files but cannot be got are hidden here (all=1 shows them; the Wiki says why: /api/unavailable)
      const hide = url.searchParams.get("all") === "1" ? [] : hiddenIds(db, c.DATA, placeOf);
      if (hide.length) { where.push(`id NOT IN (${hide.map(() => "?").join(",")})`); args.push(...hide); }
      const order = url.searchParams.get("sort") === "id" ? "id" : "name";
      const rows = db.prepare(`SELECT ${pickCols("items", url.searchParams.get("fields"))} FROM items ${whereSql(where)} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, offset);
    const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM items ${whereSql(where)}`).get(...args).n);
      return send(req, res, 200, { items: fillFromGame(db, rows), total, next_cursor: offset + rows.length < total ? cursorAt(offset + rows.length) : null });
    } })
  .add({ method: "GET", path: "/api/items/search", summary: "Item search for pickers: ?q= (id or part of a name), ?limit= (1 to 50, default 20). Small hits { id, name, category }, from an in-memory index that is rebuilt only when the items change.", handler: (req, res, c) => {
    const { db, send, url, DATA } = c, hide = new Set(url.searchParams.get("all") === "1" ? [] : hiddenIds(db, DATA, placeOf));
    const ix = indexFor(() => { const v = db.prepare("SELECT COUNT(*) AS n, MAX(updated_at) AS u FROM items").get(); return `${v.n}:${v.u}:${hide.size}`; }, () => db.prepare("SELECT id, name, category FROM items").all().filter((r) => !hide.has(r.id)));
    const hits = searchIndex(ix, url.searchParams.get("q") || "", url.searchParams.get("limit") || 20);
    return send(req, res, 200, { items: hits, total: hits.length });
  } })
  .add({ method: "GET", path: "/api/items/:id(\\d+|by)", summary: "One item with its whole record: by hub id, ?game=<game id>, or ?site=&site_id=.", handler: (req, res, c) => {
    const { db, send, url } = c;
      const game = url.searchParams.get("game"), site = url.searchParams.get("site"), siteId = url.searchParams.get("site_id");
      const id = game != null || site ? resolveItem(db, game != null ? { game } : { site, id: siteId }) : canonicalId(db, Number(c.params.id));   // an id that was merged into another item answers with that item
      if (id == null || !Number.isFinite(id)) {
        const rec = game != null ? itemRecord(db, { game }) : null;
        return rec ? send(req, res, 200, { item: null, record: rec }) : send(req, res, 404, { error: "unknown item" });
      }
      const item = db.prepare(`SELECT ${cols("items")} FROM items WHERE id = ?`).get(id);
      if (!item) return send(req, res, 404, { error: "unknown item" });
      const facts = db.prepare("SELECT key, value, note, source, captured_at FROM item_facts WHERE item_id = ?").all(id);
      const cardRow = db.prepare("SELECT json, permission_status FROM cards WHERE item_id = ?").get(item.meowdb_id ?? id);   // cards are keyed by meowdb id
      const scan = db.prepare(`SELECT ${cols("scansView")} FROM scans WHERE item_id = ? ORDER BY captured_at DESC LIMIT 1`).get(id);
      let summary = null;
      if (scan) {
        const ls = db.prepare(`SELECT l.price, l.slots, l.max_slots, l.stats_json FROM listings l WHERE l.scan_id = ? AND ${notFlaggedSql("l")} ORDER BY l.price`).all(scan.id);
        summary = { scan_id: scan.id, captured_at: scan.captured_at, window: scan.window_label, listings: ls.length, lowest: ls[0]?.price ?? null, median: median(ls.map((l) => l.price)), clean: ls.filter((l) => l.max_slots && l.slots === l.max_slots).length };
      }
      return send(req, res, 200, { item: fillOne(db, item), facts, card: cardRow ? { ...JSON.parse(cardRow.json), permission_status: cardRow.permission_status } : null, latest_scan: summary, record: itemRecord(db, { hub: id }) });
    } });

/** Unavailable items: in the game files, but nothing on record says they can be got (lib/availability.mjs). The Wiki shows them in a tab; the apps hide the ones marked "hidden". */
apiRoutes
  .add({ method: "GET", path: "/api/unavailable", summary: "Unavailable items with the reason, per category and sub-category (?category=, ?sub=, ?q=, ?only=hidden|unverified, ?limit=, ?cursor=); the summary counts every category.", handler: (req, res, c) => {
    const q = c.url.searchParams, idx = availability(c.db, c.DATA, placeOf), want = (q.get("q") || "").toLowerCase(), cat = q.get("category"), sub = q.get("sub"), only = q.get("only");
    const all = [];
    for (const r of c.db.prepare("SELECT id, name, category, site_category, site_sub, level, job, icon_url, game_id FROM items").all().map((x) => fillOne(c.db, x))) {
      const v = idx.get(Number(r.id)); if (!v || v.available) continue;
      const pl = placeOf(r); all.push({ id: r.id, name: r.name, top: pl.top, sub: pl.sub, level: r.level, job: r.job, icon_url: r.icon_url, game_id: r.game_id, reason: v.reason, hidden: v.hide, strong: v.strong, by: v.by });
    }
    const counts = new Map();
    for (const r of all) { const k = r.top + "\u0000" + (r.sub || ""); const e = counts.get(k) || { category: r.top, sub: r.sub, count: 0, hidden: 0 }; e.count++; if (r.hidden) e.hidden++; counts.set(k, e); }
    const rows = all.filter((r) => (!cat || r.top === cat) && (!sub || r.sub === sub) && (!want || r.name.toLowerCase().includes(want)) && (only !== "hidden" || r.hidden) && (only !== "unverified" || !r.hidden))
      .sort((a, b) => Number(b.strong) - Number(a.strong) || a.top.localeCompare(b.top) || String(a.sub).localeCompare(String(b.sub)) || a.name.localeCompare(b.name));
    const loopback = isHost(clientAddress(req)), pg = pageOf(rows, pageParams(c.url, { loopback, defaultLimit: 300, maxLoopback: 2000 }));
    return c.send(req, res, 200, { summary: [...counts.values()].sort((a, b) => a.category.localeCompare(b.category) || String(a.sub).localeCompare(String(b.sub))), total: pg.total, items: pg.items, next_cursor: pg.next_cursor });
  } })
  .add({ method: "GET", path: "/api/crate-items", summary: "The hub item ids of one crate (?crate=holiday-12-16, the NX catalog crate id), for scanning a crate the sites do not filter by yet.", handler: (req, res, c) => {
    const r = crateItemIds(c.db, c.DATA, String(c.url.searchParams.get("crate") || ""));
    return r ? c.send(req, res, 200, r) : c.send(req, res, 404, { error: "unknown crate" });
  } })
  .add({ method: "POST", path: "/api/availability", summary: "Your correction for one item: { id, available: true | false | null } (null returns it to the rule).", limit: 2048, body: s.object({ id: s.int({ min: 1, max: 1e9 }), available: (v) => (v === true || v === false || v === null ? { ok: true, value: v } : { ok: false, error: "available must be true, false or null" }) }), handler: (req, res, c) => {
    setOverride(c.DATA, c.body.id, c.body.available);
    return c.send(req, res, 200, { ok: true, id: c.body.id, available: c.body.available });
  } });

apiRoutes
  .add({ method: "POST", path: "/api/ext/token", summary: "A Chrome-extension device enrols and gets its write token (extension origins only; a revoked device is refused).", limit: 2048, body: s.object({ device: s.string({ min: 8, max: 64 }), name: s.optional(s.string({ max: 80 })) }), handler: (req, res, c) => {
    if (!String(req.headers.origin || "").startsWith("chrome-extension://")) return c.send(req, res, 403, { error: "extensions only" });
    const r = c.extTokens.enrol(c.body.device, c.body.name);
    return "error" in r ? c.send(req, res, r.revoked ? 403 : 400, { error: r.error }) : c.send(req, res, 200, { ok: true, id: r.id, token: r.token });
  } })
  .add({ method: "GET", path: "/api/ext/tokens", summary: "The enrolled extension devices (name, times, revoked), no secrets; this PC only.", handler: (req, res, c) => isHost(clientAddress(req)) ? c.send(req, res, 200, { devices: c.extTokens.list() }) : c.send(req, res, 404, { error: "not found" }) })
  .add({ method: "POST", path: "/api/ext/revoke", summary: "Revoke an extension device { id }: its token stops working and it cannot enrol again until allowed (needs the local write token when sent without an Origin).", limit: 1024, body: s.object({ id: s.string({ min: 1, max: 40 }) }), handler: (req, res, c) => { const ok = c.extTokens.revoke(c.body.id); return c.send(req, res, ok ? 200 : 404, { ok }); } })
  .add({ method: "POST", path: "/api/ext/allow", summary: "Let a revoked extension device enrol again { device } (needs the local write token when sent without an Origin).", limit: 1024, body: s.object({ device: s.string({ min: 1, max: 64 }) }), handler: (req, res, c) => { const ok = c.extTokens.allow(c.body.device); return c.send(req, res, ok ? 200 : 404, { ok }); } });
apiRoutes
  .add({ method: "GET", path: "/api/listing-flags", summary: "The listings marked sold, gone, fake or hidden (newest first): ?item_id=, ?reason=, ?limit=; POST /api/listing-flags { item_id, sig, price, reason, restore } marks or brings one back.", handler: (req, res, c) => { const q = c.url.searchParams; return c.send(req, res, 200, { flags: listFlags(c.db, { item_id: Number(q.get("item_id")) || 0, reason: q.get("reason") || "", limit: Number(q.get("limit")) || 100 }) }); } });
apiRoutes
  .add({ method: "GET", path: "/api/hunt-stats", summary: "Listings of the newest scan of every item that pass stat rules (the extension's Hunt tab): ?stats=luk:5,dex:3 &match=all|any &cat=Equip &sub=Top,Bottom &job=Thief &lvMin= &lvMax= &name= &slots=<min slots left> &clean=1 &within=<minutes> &sort=price|newest|stat|pp (pp = price per point of &per=<stat>) &limit=<=500.", handler: (req, res, c) => {
    const q = c.url.searchParams, num = (k) => (q.get(k) ? Number(q.get(k)) : null);
    const r = huntStats(c.db, { rules: parseRules(q.get("stats")), match: q.get("match") === "any" ? "any" : "all", cat: q.get("cat") ?? "", sub: q.get("sub") ?? "", job: q.get("job") ?? "", lvMin: num("lvMin") ?? 0, lvMax: num("lvMax") ?? 0, name: q.get("name") ?? "", minSlots: num("slots"), clean: q.get("clean") === "1", withinMin: num("within"), sort: ["newest", "stat", "pp"].includes(q.get("sort") ?? "") ? /** @type {any} */ (q.get("sort")) : "price", per: q.get("per") ?? "", limit: num("limit") ?? 100 });
    return c.send(req, res, 200, r);
  } });
apiRoutes
  .add({ method: "GET", path: "/api/listing-stats", summary: "The notable stats of scanned listings and sales with the item's clean value and range from the game files: ?item=<id> and/or ?stat=watk|luk|dex|..., ?min=, ?max=, ?limit= (up to 500).", handler: (req, res, c) => {
    const q = c.url.searchParams, item = Number(q.get("item")), stat = q.get("stat"), min = Number(q.get("min")), max = Number(q.get("max"));
    if (!(item > 0) && !stat) return c.send(req, res, 400, { error: "give ?item= and/or ?stat=" });
    const where = [], args = [];
    if (item > 0) { where.push("ls.item_id = ?"); args.push(item); }
    if (stat) { where.push("ls.stat = ?"); args.push(String(stat).slice(0, 20)); }
    if (q.get("min") != null && Number.isFinite(min)) { where.push("ls.value >= ?"); args.push(min); }
    if (q.get("max") != null && Number.isFinite(max)) { where.push("ls.value <= ?"); args.push(max); }
    const limit = Math.max(1, Math.min(Number(q.get("limit")) || 100, 500));
    const rows = c.db.prepare(`SELECT ls.source, ls.ref_id, ls.item_id, ls.stat, ls.value, ls.base, ls.lo, ls.hi, COALESCE(l.price, s.price) AS price FROM listing_stats ls LEFT JOIN listings l ON ls.source = 'listing' AND l.id = ls.ref_id LEFT JOIN sales s ON ls.source = 'sale' AND s.id = ls.ref_id WHERE ${andWhere(where)} ORDER BY ls.value DESC, ls.ref_id DESC LIMIT ?`).all(...args, limit);
    return c.send(req, res, 200, { rows, count: rows.length });
  } });
apiRoutes
  .add({ method: "GET", path: "/api/need", summary: "What the hub still needs from one site: ?site=cozy.markets|meso.watch|meowdb.com|kerning.gg|g2g|classicrank|nexon, optional &since=<stamp> (answers { same: true } when nothing changed), &ds=<dataset>&after=<item id> to page, &hours=1..168 (price freshness; static datasets only: market datasets are never listed fresh), &marks=1&ds=prices|sales|listings|snapshots|history|meso|megaphone for per-item watermarks [item id, newest time, newest signature]. Short arrays, at most 2000 per dataset, ETag and 304.", handler: (req, res, c) => {
    const q = c.url.searchParams, site = q.get("site") || "";
    if (!/^\d{0,15}$/.test(q.get("after") || "") || !/^\d{0,3}$/.test(q.get("hours") || "") || !/^[a-z0-9_-]{0,40}$/i.test(q.get("ds") || "")) return c.send(req, res, 400, { error: "after and hours must be whole numbers, ds a dataset name" });
    if (!SITES.includes(site)) return c.send(req, res, 400, { error: "site must be one of " + SITES.join(", ") });
    if (q.get("queue")) {
      const r = needQueue(c.db, site, { limit: Number(q.get("limit")) || 200 });
      return r ? c.send(req, res, 200, r) : c.send(req, res, 400, { error: "this site has no market queue" });
    }
    if (q.get("marks")) {
      const mk = needMemo.get(["marks", site, q.get("ds") || "", q.get("after") || ""].join("|"), { ttl: 10000, version: () => needVersion(c.db), volatile: ["t"] }, () => buildMarks(c.db, site, q.get("ds") || "", q.get("after")));
      if (!mk.value) return c.send(req, res, 400, { error: "ds is not a market dataset of this site" });
      return c.send(req, res, 200, JSON.stringify(mk.value), "application/json; charset=utf-8", mk.pre);
    }
    const key = ["need", site, q.get("hours") || "", q.get("ds") || "", q.get("after") || ""].join("|");
    const e = needMemo.get(key, { ttl: 20000, version: () => needVersion(c.db), volatile: ["t"] }, () => buildNeed(c.db, site, { hours: q.get("hours") || 6, ds: q.get("ds"), after: q.get("after"), DATA: c.DATA }));
    const stamp = e.pre.tag.slice(1, -1);
    if (q.get("since") === stamp) return c.send(req, res, 200, { site, same: true, stamp });
    return c.send(req, res, 200, JSON.stringify({ ...e.value, stamp }), "application/json; charset=utf-8", e.pre);
  } });

apiRoutes
  .add({ method: "GET", path: "/api/game/status", summary: "The game files: version and extract time, whether the game changed since, items the sites showed that the game does not have (refused), the last extract's changes.", handler: (req, res, c) => c.send(req, res, 200, c.watch.status(gameNameSet(c.db))) })
  .add({ method: "GET", path: "/api/game/triage", summary: "The owner's stored decisions about unmatched names: ignored (not in game / not an item) and spelling aliases.", handler: (req, res, c) => c.send(req, res, 200, c.watch.decisions()) })
  .add({ method: "POST", path: "/api/game/triage", summary: "Decide one unmatched name: { kind: ignore | not_item | alias | undo, name, item_id? (alias: a game id), reason? }. Stored additively and reversible with undo; logged.", limit: 2048, body: s.object({ kind: s.string({ oneOf: ["ignore", "not_item", "alias", "undo"] }), name: s.string({ min: 1, max: 120 }), item_id: s.optional(s.int({ min: 1, max: 1e9 })), reason: s.optional(s.string({ max: 200 })) }), handler: (req, res, c) => {
    const out = c.watch.triage(c.body, (id) => { try { return c.db.prepare("SELECT name FROM game_items WHERE game_id = ?").get(id)?.name ?? null; } catch { return null; } });
    return c.send(req, res, out.ok ? 200 : 400, out);
  } })
  .add({ method: "POST", path: "/api/game/extract", body: BODY["/api/game/extract"], summary: "Run the game extract again from the installed game (needs the local write token when sent without an Origin); the new, edited and removed items are reported in /api/game/status.", limit: 1024, handler: (req, res, c) => { const r = c.watch.startExtract(); return c.send(req, res, r.ok ? 202 : 409, r); } })
  .add({ method: "POST", path: "/api/game/refused/clear", body: BODY["/api/game/refused/clear"], summary: "Forget the list of refused items (the pop-up's dismiss).", limit: 1024, handler: (req, res, c) => { clearRefused(); return c.send(req, res, 200, { ok: true }); } });

apiRoutes
  .add({ method: "GET", path: "/api/game/version", summary: "Game version and maintenance: our extract (build, date, inferred version), the newest update post, up_to_date true/false/null with a reason, next/current/recent maintenance, last 30 updates.", handler: (req, res, c) => {
    const e = needMemo.get("game-version", { ttl: 60000, version: () => gameVersionRev(), volatile: ["generated_at"] }, () => describeGameVersion(gameStore(c.DATA)));
    return c.send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } });
let storeCache = null;
/** The parsed store, built once per hub run and again after a post is saved (see refreshGameVersion). */
function gameStore(DATA) { return (storeCache ??= rebuildGameVersion(DATA)); }
/** Called when /api/nexon/post saves a changed post and at hub start: rebuilds data/game/version.json and the answer. */
export function refreshGameVersion(DATA) { storeCache = rebuildGameVersion(DATA); return storeCache; }

export async function routeApi(req, res, p, url, { db, DATA, send, shutdown, watch, extTokens }) {
  if (await apiRoutes.dispatch(req, res, p, { db, DATA, send, shutdown, url, watch, extTokens })) return true;
  if (await trackerRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await sessionRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await hotkeyRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await sinRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await scrollRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await tableRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await ledgerRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await siteDataRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await wikiRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await filterRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  return null;
}
