import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { cols } from "./lib/fields.mjs";
import { pageParams, pageOf, cursorAt } from "../../../shared/node/paging.mjs";
import { hiddenIds } from "./lib/availability.mjs";
import { notFlaggedSql, flagListing, restoreListing } from "./lib/listing-flags.mjs";
import { huntOneStat } from "./lib/hunt-compat.mjs";
import { parseRules } from "./lib/hunt-stats.mjs";
import { placeOf } from "./routes-hubdb.mjs";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { txBegin, txCommit, txRollback } from "./lib/sql.mjs";
// Hub routes for market data: price lists read from list pages, jobs, icons, item stats and the overview.
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { freshPace, nextPace } from "./lib/pace.mjs";
import { getState, recordPoll, validSource } from "./lib/source-state.mjs";
import { readFile as rfPace, writeFile as wfPace } from "node:fs/promises";
let PACES = null, paceT = null;
const PACE_FILE = new URL("./data/pace.json", import.meta.url);
async function paces() { if (!PACES) { try { PACES = JSON.parse(await rfPace(PACE_FILE, "utf8")); } catch { PACES = {}; } } return PACES; }
function savePaces() { clearTimeout(paceT); paceT = setTimeout(() => wfPace(PACE_FILE, JSON.stringify(PACES, null, 1)).catch(() => {}), 1000); }
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { canonicalId, knownItemId, skipUnknown, upsertItems, insertPricePoints, latestPriceList, createJob, getJob, listJobs, updateJob, upsertItemStats, itemStatsFor, itemStatsForRows, overview, nameKey, saveExternalIds, externalIds } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { fitCalibration } from "./lib/market-calibration.mjs";
import { getPrefs, setPref } from "./lib/prefs-file.mjs";
import { buildInflation } from "./lib/market-inflation.mjs";
import { refreshWorn, wornByGameId, saveFashionPage } from "./lib/classicrank.mjs";
import { ownIcons } from "./lib/own-icons.mjs";
import { memo } from "./lib/memo.mjs";
import { cashInsights } from "./lib/cash-insights.mjs";
import { saveMegaphone, megaphoneFor, megaphoneAll, megaphoneHistory } from "./lib/megaphone.mjs";
import { fileMegaphoneFeed } from "./lib/megaphone-feed.mjs";
import { marketByType } from "./lib/market-by-type.mjs";
import { scrollUsage } from "./lib/scroll-usage.mjs";
import { variantData } from "./lib/variants-data.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { readVersioned, writeVersioned } from "../../../shared/node/versioned-json.mjs";
const STATE_LOCKS = new Map();
import { scrollPrices } from "./lib/scroll-prices.mjs";
import { readFileSync } from "node:fs";
import { suiteRoot } from "../../../shared/node/userdir.mjs";
import { ownIconFor } from "./lib/own-icons.mjs";

// what the active NX Portfolio profile holds, so the market knows it too
export function activeHoldings(DATA) {
  // one place for your portfolios: the shared user data folder (work-files/userdata/MSClassicSuite/nx-portfolio), the same one the NX Portfolio writes
  const dir = join(suiteRoot("MSClassicSuite"), "nx-portfolio");
  try {
    const prof = JSON.parse(readFileSync(join(dir, "profiles.json"), "utf8")).active;
    return JSON.parse(readFileSync(join(dir, "profiles", prof, "portfolio.json"), "utf8")).holdings || [];
  } catch { return []; }
}
const TTL = 600000;
/** Memoised builds (lib/memo.mjs): shared by the routes and by the warm-up at hub start. */
export const infEntry = (db, DATA, refresh = false) => memo.get("inflation", { ttl: TTL, volatile: ["updated", "updated_at"], refresh }, () => ownIcons(buildInflation(db, DATA)));
export const infBest = (db, DATA, refresh = false) => memo.get("inflation-best", { ttl: TTL, volatile: ["updated", "updated_at"], refresh }, () => { const { updated, lastDay, tax, best, buyWindow } = infEntry(db, DATA, refresh).value; return { updated, lastDay, tax, best, buyWindow }; });
export const calEntry = (db, refresh = false) => memo.get("calibration", { ttl: TTL, volatile: ["updated_at"], refresh }, () => fitCalibration(db));
export const cashEntry = (db, DATA) => memo.get("cash-insights", { ttl: 120000, volatile: ["at"] }, () => {
  const forecast = new Map((infEntry(db, DATA).value.items || []).map((o) => [String(o.name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), { f30: o.f30, call: o.call30?.call, why: o.call30?.why }]));
  return ownIcons(cashInsights({ db, DATA, holdings: activeHoldings(DATA), forecast }));
});
/** Builds the slow answers in the background after the hub starts (never blocks start). */
/** @param {any} db @param {string} DATA @param {(m: string) => void} [log] */
export function warmMarket(db, DATA, log = (_m) => {}) {
  for (const [name, fn] of /** @type {[string, () => any][]} */ ([["inflation", () => infBest(db, DATA)], ["calibration", () => calEntry(db)], ["cash-insights", () => cashEntry(db, DATA)]])) {
    setTimeout(() => { const t = Date.now(); try { fn(); log(`warmed ${name} in ${Date.now() - t} ms`); } catch (e) { log(`warm ${name} failed: ${e.message}`); } }, 1500).unref?.();
  }
}

const PREF_KEYS = new Set(["theme", "nav", "shape", "cursor", "livereload", "collapsed", "cursorScale", "sinState", "labState", "gender"]);
const SOURCE_HOSTS = new Set(["cozy.markets", "meso.watch", "meowdb.com", "www.g2g.com"]);

// The page an app should open for a job. Only the sites we read are allowed, and only https.
export function jobOpenUrl(job) {
  const p = job.params || {};
  let base = null;
  if (["list-prices", "page", "equip-db", "meso-price"].includes(job.kind)) base = p.url;
  if (job.kind === "cozy-history") base = `https://cozy.markets/items/${Number((p.ids || [])[0]) || 0}`;
  if (job.kind === "items-scan") base = `https://cozy.markets/items/${Number((p.ids || [])[0]) || 0}`;
  if (job.kind === "mesowatch-scan") base = "https://meso.watch/";
  if (job.kind === "card-scan") base = `https://meowdb.com/msclassic/item-db/${Number((p.meowdb_ids || [])[0]) || 0}`;
  if (job.kind === "history-scan") base = `https://meowdb.com/msclassic/item-db/${Number((p.meowdb_ids || [])[0]) || 0}`;
  if (!base) return null;
  const u = new URL(base);
  if (u.protocol !== "https:" || !SOURCE_HOSTS.has(u.hostname)) return null;
  u.hash = `msc-job=${job.id}`;
  return u.toString();
}

const PNG_FULL = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** True when the bytes start with the full 8-byte PNG signature. */
export const isPng = (buf) => buf.length >= 8 && PNG_FULL.every((b, i) => buf[i] === b);
const PREF_VALUE_MAX = 2 * 1024 * 1024;   // one saved setting (an app's state is a JSON string) may not be larger than this
const BULK_ICON_MAX = 64 * 1024;          // one icon in a bulk post, decoded
const PNG = [0x89, 0x50, 0x4e, 0x47], GIF = [0x47, 0x49, 0x46, 0x38];
function imageExt(buf) {
  if (PNG.every((b, i) => buf[i] === b)) return "png";
  if (GIF.every((b, i) => buf[i] === b)) return "gif";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

// name key -> item id for price points from sites without our ids. Rebuilt only when the items table changed (count, highest id, total name length)
// or after a minute, instead of reading every item on every post.
const NAME_MAP = { db: null, fp: "", at: 0, map: new Map() };
export function nameToId(db) {
  const fp = JSON.stringify(db.prepare("SELECT COUNT(*) c, MAX(id) m, SUM(LENGTH(name)) l FROM items").get());
  if (NAME_MAP.db === db && NAME_MAP.fp === fp && Date.now() - NAME_MAP.at < 60000) return NAME_MAP.map;
  const map = new Map();
  for (const r of db.prepare("SELECT id, name FROM items ORDER BY id").all()) { const k = nameKey(r.name); if (!map.has(k)) map.set(k, r.id); }
  Object.assign(NAME_MAP, { db, fp, at: Date.now(), map });
  return map;
}

/** Adds game ids to data/icons/meowdb/_missing.json (ids cdn.meowdb.com has no icon for); returns how many are listed now. */
async function addMeowdbMissing(DATA, ids) {
  const dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
  const file = join(dir, "_missing.json"); let miss = []; try { miss = JSON.parse(await readFile(file, "utf8")); } catch { /* new */ }
  const all = [...new Set([...miss, ...ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)])];
  await writeFile(file, JSON.stringify(all)); return all.length;
}

/** Read-only market routes on the route table (documented in docs/API-ROUTE-TABLE.md). */
const JSON_UTF8 = "application/json; charset=utf-8";
export const marketRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/cash-insights", summary: "Cash Shop insights: worn (ClassicRank), totals listed and sold, volume, NX rate, crates, prediction and buy/hold/sell per item.", handler: (req, res, c) => { const e = cashEntry(c.db, c.DATA); c.send(req, res, 200, e.text, JSON_UTF8, e.pre); } })
  .add({ method: "GET", path: "/api/market-by-type", summary: "Market totals per item type.", handler: (req, res, c) => c.send(req, res, 200, { types: marketByType(c.db) }) })
  .add({ method: "GET", path: "/api/scroll-prices", summary: "Scroll prices.", handler: (req, res, c) => c.send(req, res, 200, scrollPrices(c.db)) })
  .add({ method: "GET", path: "/api/variants", summary: "Price variants of one item: ?item_id=, ?stat=, ?days= (default 30), ?obs=1.", handler: (req, res, c) => {
    const q = c.url.searchParams, id = Number(q.get("item_id")); if (!id) return c.send(req, res, 400, { error: "item_id required" });
    const d = variantData(c.db, id, { stat: q.get("stat") || null, days: Number(q.get("days")) || 30, withObs: q.get("obs") === "1" });
    return d ? c.send(req, res, 200, d) : c.send(req, res, 404, { error: "no such item" });
  } })
  .add({ method: "GET", path: "/api/scroll-usage", summary: "Scroll usage (cached 60 s).", handler: (req, res, c) => { const e = memo.get("scroll-usage", { ttl: 60000, volatile: ["at"] }, () => scrollUsage(c.db)); c.send(req, res, 200, e.text, JSON_UTF8, e.pre); } })
  .add({ method: "GET", path: "/api/worn", summary: "Worn counts per game id (ClassicRank).", handler: (req, res, c) => c.send(req, res, 200, { items: [...wornByGameId(c.db).values()] }) })
  .add({ method: "GET", path: "/api/megaphone/history", summary: "Megaphone price history: ?item_id=, ?days=.", handler: (req, res, c) => c.send(req, res, 200, { history: megaphoneHistory(c.db, c.url.searchParams.get("item_id"), c.url.searchParams.get("days")) }) })
  .add({ method: "GET", path: "/api/megaphone", summary: "Megaphone listings: ?name= for one item, else all.", handler: (req, res, c) => { const n = c.url.searchParams.get("name"); c.send(req, res, 200, n ? { item: megaphoneFor(c.db, n) } : { items: megaphoneAll(c.db) }); } })
  .add({ method: "GET", path: "/api/rate-limits", summary: "Rate limits the hub met in the last 24 hours and the 20 latest.", handler: (req, res, c) => {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    c.send(req, res, 200, { last24h: c.db.prepare("SELECT host, COUNT(*) n, MAX(at) last_at FROM rate_limits WHERE at > ? GROUP BY host").all(since), recent: c.db.prepare("SELECT host, path, wait_ms, at FROM rate_limits ORDER BY id DESC LIMIT 20").all() });
  } })
  .add({ method: "GET", path: "/api/external-ids", summary: "Ids other sites use per source: ?source=, ?q=, ?limit= (up to 5000).", handler: (req, res, c) => { const q = c.url.searchParams; c.send(req, res, 200, { rows: externalIds(c.db, { source: q.get("source") || undefined, q: q.get("q") || undefined, limit: Math.min(5000, Number(q.get("limit")) || 500) }) }); } })
  .add({ method: "GET", path: "/api/overview", summary: "Overview counts.", handler: (req, res, c) => c.send(req, res, 200, overview(c.db)) });

/** Write routes on the route table: each has a size limit and a body check, so the handler gets a body of the right shape. */
const isObj = (/** @type {any} */ v) => v && typeof v === "object" && !Array.isArray(v);
export const marketWriteRoutes = createRouteTable()
  .add({ method: "POST", path: "/api/listing-flags", summary: "Flag or restore one listing: { item_id, sig, restore?, price?, reason?, detail? }.", limit: 256 * 1024,
    body: (/** @type {any} */ v) => (isObj(v) && Number.isInteger(Number(v.item_id)) && v.sig ? { ok: true, value: v } : { ok: false, error: "item_id and sig required" }),
    handler: (req, res, c) => {
      const b = /** @type {any} */ (c.body);
      if (b.restore) restoreListing(c.db, Number(b.item_id), String(b.sig));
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
  .add({ method: "POST", path: "/api/rate-limits", summary: "Record a rate limit a site answered with: { host, path?, wait_ms?, at? }.", limit: 4096,
    body: (/** @type {any} */ v) => (isObj(v) && typeof v.host === "string" ? { ok: true, value: v } : { ok: false, error: "host required" }),
    handler: (req, res, c) => {
      const b = /** @type {any} */ (c.body);
      c.db.prepare("INSERT INTO rate_limits (host, path, wait_ms, at) VALUES (?, ?, ?, ?)").run(b.host.slice(0, 80), String(b.path || "").slice(0, 200), Number(b.wait_ms) || null, b.at || new Date().toISOString());
      c.send(req, res, 200, { ok: true });
    } })
  .add({ method: "POST", path: "/api/external-ids", summary: "Ids another site uses for our items: { source, rows: [{ id, ... }] } (up to 100000 rows).", limit: 16 * 1024 * 1024,
    body: (/** @type {any} */ v) => (isObj(v) && /^[a-z0-9.-]{3,40}$/.test(v.source || "") && Array.isArray(v.rows) ? { ok: true, value: v } : { ok: false, error: "source and rows[] required" }),
    handler: (req, res, c) => {
      const body = /** @type {any} */ (c.body);
      const rows = body.rows.filter((/** @type {any} */ x) => x && x.id != null).slice(0, 100000);
      c.send(req, res, 200, { ok: true, saved: saveExternalIds(c.db, body.source, rows) });
    } });

/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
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
      return send(req, res, 200, { jobs: listJobs(db, { status: url.searchParams.get("status"), limit: Math.min(Number(url.searchParams.get("limit")) || 30, 200) }) });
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
      if (src.startsWith("/") && !src.startsWith("//")) { res.writeHead(302, { Location: src }); return res.end(); }   // an address on this hub
      return send(req, res, 404, { error: "no picture" });
  } })
  .add({ method: "GET", path: "/api/icons/missing", summary: "Read /api/icons/missing", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const rows = db.prepare("SELECT id FROM items WHERE icon_url IS NULL ORDER BY id LIMIT ?").all(Math.min(Number(url.searchParams.get("limit")) || 100, 1000));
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
      const rows = category
        // the site's own sub-category wins (Dark Pilfer is saved under "Equip" and Dark Cleave under "Claw", but both say Hat / Gloves on the site)
        ? db.prepare("SELECT id, name, category, site_sub, usual, lowest, icon_url, level, last_scanned, job, game_id FROM items WHERE (site_sub = ? OR ((site_sub IS NULL OR site_sub = '') AND category = ?)) AND COALESCE(site_category, '') <> 'Cash' ORDER BY name").all(category, category)
        : db.prepare("SELECT id, name, category, site_sub, usual, lowest, icon_url, level, last_scanned, job, game_id FROM items WHERE category NOT IN ('Use','Etc','Setup','Cash','Scrolls','Other') AND COALESCE(site_category, '') <> 'Cash' ORDER BY name").all();   // cash equips cannot be scrolled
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
      return send(req, res, 200, { items: rows });
  } })
  .add({ method: "GET", path: "/api/price-by-stat", summary: "Price tiers of one item by a stat (for example Steel Slain by W.ATT), from its newest scan: rows of { value, slots, count, min, p25, median } where slots is the upgrade slots left.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const id = Number(url.searchParams.get("item_id")), stat = url.searchParams.get("stat");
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
      const q = (a, f) => { const s = [...a].sort((x, y) => x - y); const pos = (s.length - 1) * f; const lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo); };
      const rows = [...groups.values()].map((g) => ({ value: g.value, slots: g.slots, count: g.prices.length, min: Math.min(...g.prices), p25: Math.round(q(g.prices, 0.25)), median: Math.round(q(g.prices, 0.5)) })).sort((a, b) => a.value - b.value || (a.slots ?? 99) - (b.slots ?? 99));
      return send(req, res, 200, { item_id: id, stat, scan, rows });
  } })
  .add({ method: "GET", path: "/api/listings", summary: "Newest scan's listings of one item, with stats: what Scroll Lab prices states from.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const id = Number(url.searchParams.get("item_id"));
      if (!id) return send(req, res, 400, { error: "item_id required" });
      const scan = db.prepare("SELECT id, captured_at, window_label, window_seconds FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id);
      const item = db.prepare("SELECT id, name, level, usual, icon_url, site_sub, game_id FROM items WHERE id = ?").get(id);
      if (!scan) return send(req, res, 200, { item, scan: null, listings: [] });
      const listings = db.prepare("SELECT price, slots, max_slots, stats_json, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was FROM listings WHERE scan_id = ? AND price > 0 ORDER BY price").all(scan.id)
        .map((l) => ({ price: l.price, slots: l.slots, stock: l.stock, listed_at: l.listed_at, vs_fm: l.vs_fm, channel: l.channel, room: l.room, shop: l.shop, shop_title: l.shop_title, map_name: l.map_name, was: l.was, stats: l.stats_json ? JSON.parse(l.stats_json) : {} }));
      // listings you marked unavailable stay out, even when a later scan brings the same one back
      const sigOf = (l) => `${l.price}|${l.listed_at}|${l.channel}|${l.room}`;
      const flags = new Map(db.prepare("SELECT sig, reason, flagged_at, detail_json FROM listing_flags WHERE item_id = ?").all(id).map((f) => [f.sig, f]));
      const kept = [], removed = [];
      for (const l of listings) { const f = flags.get(sigOf(l)); if (f) removed.push({ ...l, sig: sigOf(l), reason: f.reason, flagged_at: f.flagged_at }); else kept.push({ ...l, sig: sigOf(l) }); }
      return send(req, res, 200, { item, scan, listings: kept, removed });
  } })
  .add({ method: "GET", path: "/api/history", summary: "The history of one item: market snapshots over time and the sales seen.", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const id = Number(url.searchParams.get("item_id"));
      if (!Number.isInteger(id)) return send(req, res, 400, { error: "item_id required" });
      const limit = Math.min(Number(url.searchParams.get("limit")) || 500, 5000);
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
      const INF = { data: infEntry(db, DATA).value, at: Date.now() };
      const ids = new Set(String(url.searchParams.get("ids") || "").split(",").map(Number).filter(Boolean));
      const names = new Set(String(url.searchParams.get("names") || "").split("|").map((n) => n.trim().toLowerCase()).filter(Boolean));
      const pick = (o) => ({ id: o.id, name: o.name, price: o.price, call: o.call30?.call || null, why: o.call30?.why || null, f30: o.f30 ?? null, lo: o.f30lo ?? null, hi: o.f30hi ?? null, gain30Pct: o.gain30Pct ?? null, perDay: o.rate?.day ?? null, perHour: o.rate?.hour ?? null, up: o.analog?.up ?? null, n: o.analog?.n ?? 0, extreme: !!o.extreme });
      const all = url.searchParams.get("all") === "1";
      const items = (INF.data.items || []).filter((o) => all || ids.has(o.id) || names.has(String(o.name).toLowerCase())).map(pick);
      return send(req, res, 200, { at: new Date(INF.at).toISOString(), horizon: 30, items });
  } })
  .add({ method: "GET", path: "/api/market-calibration", summary: "Read /api/market-calibration", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const e = calEntry(db, url.searchParams.get("refresh") === "1");
      return send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } })
  .add({ method: "GET", path: "/api/history-batch", summary: "Read /api/history-batch", handler: async (req, res, c) => {
    const { send, db, url } = c;
      const names = String(url.searchParams.get("names") || "").split("|").map((n) => n.trim()).filter(Boolean).slice(0, 200);
      const out = {};
      const sales = db.prepare("SELECT substr(sold_at, 1, 10) AS d, price FROM sales WHERE item_id = ? ORDER BY sold_at");
      const snaps = db.prepare("SELECT d, price FROM (SELECT substr(captured_at, 1, 10) AS d, median AS price FROM market_snapshots WHERE item_id = ?1 AND median IS NOT NULL UNION ALL SELECT day AS d, median AS price FROM daily_prices WHERE item_id = ?1 AND median IS NOT NULL) ORDER BY d");
      for (const n of names) {
        const it = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) LIMIT 1").get(n === "White Bandage" ? "White Bandage (Alt)" : n); if (!it) continue;
        const days = new Map();
        for (const r of [...sales.all(it.id), ...snaps.all(it.id)]) { if (!days.has(r.d)) days.set(r.d, []); days.get(r.d).push(r.price); }
        out[n] = [...days.entries()].sort().map(([d, a]) => { a.sort((x, y) => x - y); return { t: d, price: a[Math.floor(a.length / 2)], n: a.length }; });
      }
      return send(req, res, 200, { series: out });
  } })
  .add({ method: "GET", path: "/api/scanned-items", summary: "Equips that have a saved scan (so Scroll Lab can offer them).", handler: async (req, res, c) => {
    const { send, db, url } = c;
      // paged: ?limit= (default 500, at most 5000) and ?offset= (or ?cursor=)
      const asked = Math.trunc(Number(url.searchParams.get("limit"))), limit = Math.max(1, Math.min(Number.isFinite(asked) && asked > 0 ? asked : 500, 5000));
      const { offset } = pageParams(url, { loopback: true });
      const WHERE = "(i.site_category = 'Equip' OR i.site_sub IS NOT NULL)";
      const total = db.prepare(`SELECT COUNT(*) n FROM items i WHERE ${WHERE} AND EXISTS (SELECT 1 FROM scans WHERE item_id = i.id)`).get().n;
      const rows = db.prepare(`SELECT i.id, i.name, i.level, i.job, i.site_sub, i.icon_url, i.usual, s.captured_at, s.listing_count
        FROM items i JOIN scans s ON s.id = (SELECT MAX(id) FROM scans WHERE item_id = i.id) WHERE ${WHERE} ORDER BY i.name, i.id LIMIT ? OFFSET ?`).all(limit, offset);
      return send(req, res, 200, { items: rows, total, next_cursor: offset + rows.length < total ? cursorAt(offset + rows.length) : null });
  } })
  .add({ method: "GET", path: "/api/meso-prices", summary: "Read /api/meso-prices", handler: async (req, res, c) => {
    const { send, db } = c;
      return send(req, res, 200, { latest: db.prepare(`SELECT ${cols("meso_prices", "m")} FROM meso_prices m WHERE m.id IN (SELECT MAX(id) FROM meso_prices GROUP BY currency, server) ORDER BY currency`).all(), history: db.prepare("SELECT currency, per_1k, captured_at FROM meso_prices ORDER BY id DESC LIMIT 200").all() });
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const marketPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/jobs", summary: "Jobs", handler: async (req, res, c) => {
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/icons/meowdb-miss", summary: "ids cdn.meowdb.com has no icon for: { ids: [..] } added to data/icons/meowdb/_missing.json", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const b = c.body;
      return send(req, res, 200, { ok: true, missing: await addMeowdbMissing(DATA, Array.isArray(b?.ids) ? b.ids.slice(0, 2000) : []) });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/item-stats", summary: "Read /api/item-stats", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body;
      if (!body || !Array.isArray(body.items)) return send(req, res, 400, { error: "expected { items: [{ name, source, stats }] }" });
      for (const it of body.items) if (it.name && it.stats) upsertItemStats(db, { name: it.name, source: it.source || "manual", status: it.status, capturedAt: it.captured_at, stats: it.stats });
      return send(req, res, 200, { ok: true, count: body.items.length });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/item-detail", summary: "Base stats, level, stat ranges and the game's item id for one item (from the site's item data).", handler: async (req, res, c) => {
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/sales", summary: "Mark a listing unavailable (gone, sold, fake) or bring it back. Sales seen on the market (one row per sale; the same sale is never stored twice) and the market's daily numbers per item.", handler: async (req, res, c) => {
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/market-snapshot", summary: "Read /api/market-snapshot", handler: async (req, res, c) => {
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/icons/resolve", summary: "Fill in the game id and picture of items that have none (from maplestory.io, saved locally). Body: { limit, item_id }.", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const b = c.body.catch(() => ({}));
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/items/relink", summary: "The extension found an item's real cozy.markets id with the site's search: the hub's item moves to it (merged if it is there already).", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body, from = Number(b?.from), to = Number(b?.to);
      if (!(from > 0 && to > 0)) return send(req, res, 400, { error: "from and to required" });
      return send(req, res, 200, { ok: true, result: relinkItem(db, from, to) });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/item-places", summary: "Where each item sits in the game (category, sub category, class, level), as the site's own lists say: the central item database groups by it.", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      if (!Array.isArray(b?.rows)) return send(req, res, 400, { error: "rows required" });
      const up = db.prepare("UPDATE items SET site_category = COALESCE(?, site_category), site_sub = COALESCE(?, site_sub), job = COALESCE(?, job), level = COALESCE(?, level) WHERE id = ?");
      let n = 0; txBegin(db);
      try { for (const r of b.rows) if (Number.isInteger(Number(r.id))) n += Number(up.run(r.cat ?? null, r.sub ?? null, r.job ?? null, Number.isFinite(r.lvl) ? r.lvl : null, Number(r.id)).changes); txCommit(db); } catch (e) { txRollback(db); throw e; }
      return send(req, res, 200, { ok: true, updated: n });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/meso-prices", summary: "Real-money price of 1000 mesos (g2g.com), newest per currency.", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      if (!b || !Number.isFinite(Number(b.per_1k)) || !/^[A-Z]{3}$/.test(b.currency || "")) return send(req, res, 400, { error: "per_1k and currency required" });
      db.prepare("INSERT INTO meso_prices (source, server, currency, per_1k, sort, url, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(String(b.source || "g2g.com").slice(0, 40), String(b.server || "").slice(0, 40), b.currency, Number(b.per_1k), String(b.sort || "").slice(0, 30), String(b.url || "").slice(0, 300), b.captured_at || new Date().toISOString());
      return send(req, res, 200, { ok: true });
  } });
export async function routeMarket(req, res, p, url, { db, DATA, send, readBody }) {
  const json = async () => { try { return parseJsonSafe(await readBody(req)); } catch { return null; } };
  if (await marketRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketWriteRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  if (await marketGetRoutes.dispatch(req, res, p, { db, DATA, send, url }) || await marketPostRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;

  // Cash Shop insights: worn (ClassicRank), totals ever listed / sold, volume, NX rate, crates, prediction and buy/hold/sell per item
  if (req.method === "POST" && p === "/api/classicrank/page") { const b = await json(); if (!b?.html || !b?.url) return send(req, res, 400, { error: "expected { url, html }" }); return send(req, res, 200, saveFashionPage(db, b)); }
  if (req.method === "POST" && p === "/api/megaphone") { const b = await json(); if (!b?.text) return send(req, res, 400, { error: "expected { url, text }" }); return send(req, res, 200, saveMegaphone(db, b)); }
  if (req.method === "POST" && p === "/api/megaphone/feed") { const b = await json(); if (!b || !Array.isArray(b.rows)) return send(req, res, 400, { error: "expected { world?, rows: [...] }" }); return send(req, res, 200, fileMegaphoneFeed(db, b)); }
  if (req.method === "POST" && p === "/api/classicrank/refresh") return send(req, res, 200, await refreshWorn(db, { force: url.searchParams.get("force") === "1" }));

  // Price points from a list page (usual price, listed, sold, trend, last seen). Partial reads are fine.
  if (req.method === "POST" && p === "/api/price-points") {
    const body = await json();
    if (!body || !Array.isArray(body.points) || !body.source) return send(req, res, 400, { error: "expected { source, points: [...] }" });
    const ctx = body.context || {};
    const capturedAt = body.captured_at || new Date().toISOString();
    // A site without our item ids (meso.watch) sends names: they are matched to the same items by name, so both sites
    // fill one item. Nothing new is created from it and the item's own usual price is not overwritten; the price point
    // keeps its source, and /api/prices/list?source=any picks the newest per item.
    if (body.source !== "cozy.markets") {
      const byName = nameToId(db);
      let unmatched = 0; const unmatchedNames = [];
      for (const x of body.points) if (!Number.isInteger(Number(x.id)) || Number(x.id) <= 0) { const id = byName.get(nameKey(x.name)); if (id) x.id = id; else { unmatched++; if (unmatchedNames.length < 20) unmatchedNames.push(String(x.name ?? "").slice(0, 120)); } }
      const n = insertPricePoints(db, { source: body.source, capturedAt, context: ctx, jobId: body.job_id, points: body.points });
      return send(req, res, 200, { ok: true, saved: n, unmatched, unmatched_names: unmatchedNames });
    }
    upsertItems(db, body.points.filter((x) => Number.isInteger(Number(x.id))).map((x) => ({
      id: Number(x.id), name: x.name, site_category: ctx.category ?? null, site_sub: ctx.sub ?? null,
      category: categoryFor({ siteCategory: ctx.category, siteSub: ctx.sub, name: x.name }),
      usual: x.usual ?? null, icon_source: x.icon ?? null, source: body.source, crate: x.crate ?? ctx.crate ?? null,
    })));
    if (ctx.job && ctx.category === "Equip") { const setJob = db.prepare("UPDATE items SET job = ? WHERE id = ?"); for (const x of body.points) if (Number.isInteger(Number(x.id))) setJob.run(String(ctx.job), Number(x.id)); }
    const n = insertPricePoints(db, { source: body.source, capturedAt, context: ctx, jobId: body.job_id, points: body.points });
    return send(req, res, 200, { ok: true, saved: n });
  }

  let m = /^\/api\/jobs\/([0-9a-f]{10})$/.exec(p);
  if (m && req.method === "GET") {
    const job = getJob(db, m[1]);
    return job ? send(req, res, 200, { job }) : send(req, res, 404, { error: "unknown job" });
  }
  if (m && req.method === "POST") {
    const body = await json();
    if (!body) return send(req, res, 400, { error: "bad JSON" });
    const job = updateJob(db, m[1], { status: ["running", "done", "failed"].includes(body.status) ? body.status : undefined, progress: body.progress, result: body.result });
    return job ? send(req, res, 200, { job }) : send(req, res, 404, { error: "unknown job" });
  }

  // Icons: the extension reads the site's icon in the page and sends the bytes once; apps then show it from the hub.
  if (req.method === "POST" && (m = /^\/api\/icons\/(\d+)$/.exec(p))) {
    const body = await json();
    if (!body || !body.data_base64) return send(req, res, 400, { error: "data_base64 required" });
    const buf = Buffer.from(String(body.data_base64), "base64");
    if (buf.length < 50 || buf.length > 200 * 1024) return send(req, res, 400, { error: "icon must be 50 bytes to 200 KB" });
    const ext = imageExt(buf);
    if (!ext) return send(req, res, 400, { error: "not a PNG, GIF or WebP image" });
    const id = Number(m[1]);
    const dir = join(DATA, "icons", "cozy");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${id}.${ext}`), buf);
    upsertItems(db, [{ id, name: null, icon_url: `/data/icons/cozy/${id}.${ext}`, icon_source: body.source_url ?? null }]);
    return send(req, res, 200, { ok: true, icon_url: `/data/icons/cozy/${id}.${ext}` });
  }
  // MSClassic's own icons (meowdb's files of the game): MSClassic recoloured some items (Warrior Potion is purple there, orange in GMS),
  // so a meowdb picture always wins over maplestory.io's. The browser reads them on cdn.meowdb.com (meowdb refuses server downloads)
  // and sends the bytes here; they are kept in data/icons/meowdb/<gameId>.png and every item with that game id uses them.
  if (req.method === "POST" && (m = /^\/api\/icons\/meowdb\/(\d+)$/.exec(p))) {
    const body = await json(); const buf = Buffer.from(String(body?.data_base64 || ""), "base64");
    if (buf.length < 50 || buf.length > 200 * 1024 || !isPng(buf)) return send(req, res, 400, { error: "a PNG of 50 bytes to 200 KB required" });
    const gid = Number(m[1]), dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${gid}.png`), buf);
    const n = db.prepare("UPDATE items SET icon_url = ?, icon_source = 'meowdb' WHERE game_id = ? AND (icon_source IS NULL OR icon_source NOT LIKE 'cozy%')").run(`/data/icons/meowdb/${gid}.png`, gid).changes;
    return send(req, res, 200, { ok: true, items: n, icon_url: `/data/icons/meowdb/${gid}.png` });
  }
  // Several meowdb icons in one request: { icons: [{ id, data_base64 }] (max 40, each a PNG of 50 bytes to 64 KB), miss?: [ids meowdb has no icon for] }.
  // Each icon is checked on its own; the answer lists what was kept and what was refused, so one bad file does not lose the batch.
  if (req.method === "POST" && p === "/api/icons/meowdb-bulk") {
    const b = await json(); if (!b || !Array.isArray(b.icons)) return send(req, res, 400, { error: "expected { icons: [{ id, data_base64 }] }" });
    const dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
    const upd = db.prepare("UPDATE items SET icon_url = ?, icon_source = 'meowdb' WHERE game_id = ? AND (icon_source IS NULL OR icon_source NOT LIKE 'cozy%')");
    const saved = [], refused = []; let items = 0;
    for (const ic of b.icons.slice(0, 40)) {
      const gid = Number(ic?.id), buf = Buffer.from(String(ic?.data_base64 || ""), "base64");
      if (!(Number.isInteger(gid) && gid > 0 && gid < 1e9)) { refused.push({ id: ic?.id ?? null, why: "bad id" }); continue; }
      if (buf.length < 50 || buf.length > BULK_ICON_MAX) { refused.push({ id: gid, why: "size" }); continue; }
      if (!isPng(buf)) { refused.push({ id: gid, why: "not a PNG" }); continue; }
      await writeFile(join(dir, `${gid}.png`), buf);
      items += upd.run(`/data/icons/meowdb/${gid}.png`, gid).changes; saved.push(gid);
    }
    let missing = null;
    if (Array.isArray(b.miss) && b.miss.length) missing = await addMeowdbMissing(DATA, b.miss.slice(0, 200));
    return send(req, res, 200, { ok: true, saved: saved.length, items, refused, missing });
  }
  // Skill icons (meowdb.com/msclassic/classes/icons/<id>.png) saved by the extension into data/icons/skills/<id>.png
  if (req.method === "GET" && p === "/api/icons/skills-needed") {
    const { readdir, readFile: rfS } = await import("node:fs/promises");
    const have = new Set((await readdir(new URL("./data/icons/skills/", import.meta.url)).catch(() => [])).map((f) => f.replace(/\.png$/, "")));
    let cat = { skills: [] }; try { cat = JSON.parse(await rfS(new URL("./data/reference/skills-catalog.json", import.meta.url), "utf8")); } catch { /* none */ }
    const { releasedSkills: rel } = await import("./lib/released.mjs"); const list = []; for (const sk of await rel((await import("node:url")).fileURLToPath(new URL("./data/", import.meta.url)), cat.skills || [])) { const m = String(sk.icon_url || "").match(/\/icons\/(\d+)\.png/); if (m && !have.has(m[1])) list.push({ id: m[1], url: sk.icon_url }); }
    return send(req, res, 200, { items: list, saved: have.size });
  }
  { const m = req.method === "POST" && p.match(/^\/api\/icons\/skill\/(\d+)$/);
    if (m) { const { writeFile: wfS, mkdir: mkS } = await import("node:fs/promises"); const b = await json(); const buf = Buffer.from(String(b?.data_base64 || ""), "base64");
      if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50) return send(req, res, 400, { error: "not a PNG" });
      const dir = new URL("./data/icons/skills/", import.meta.url); await mkS(dir, { recursive: true }); await wfS(new URL(m[1] + ".png", dir), buf); return send(req, res, 200, { ok: true }); } }



  // Settings that follow you across apps. Only a fixed list of keys is accepted.
  // Every app's saved state, in one place (shared/js/central-store.mjs keeps each app's localStorage keys in step with this)
  if (p === "/api/appstate") {
    const dir = join(suiteRoot("MSClassicSuite"), "hub-user", "appstate");
    const file = (app) => join(dir, String(app || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40) + ".json");
    const readState = (app) => readVersioned(file(app), { schema: 1, fallback: {} });   // version 0 (a flat object) reads as version 1 unchanged
    if (req.method === "GET") { const app = url.searchParams.get("app"); if (!app) return send(req, res, 400, { error: "app required" }); return send(req, res, 200, { app, state: readState(app) }); }
    if (req.method === "POST") {
      const b = await json(); if (!b?.app || typeof b.key !== "string") return send(req, res, 400, { error: "expected { app, key, value }" });
      // one write at a time per app, so two keys saved at once cannot overwrite each other
      const f = file(b.app), prev = STATE_LOCKS.get(f) || Promise.resolve();
      const next = prev.then(async () => { const st = readState(b.app); if (b.value == null) delete st[b.key]; else st[b.key] = String(b.value).slice(0, 5e6); await writeVersioned(f, st, 1); });
      STATE_LOCKS.set(f, next.catch(() => {})); await next;
      return send(req, res, 200, { ok: true });
    }
  }
  if (req.method === "POST" && p === "/api/prefs") {
    const body = await json();
    if (!body || !PREF_KEYS.has(body.key)) return send(req, res, 400, { error: "unknown preference" });
    if (JSON.stringify(body.value ?? null).length > PREF_VALUE_MAX) return send(req, res, 413, { error: "preference value too large" });
    setPref(body.key, body.value);
    return send(req, res, 200, { ok: true });
  }




  // The extension's learned pace per site (lib/pace.mjs). GET gives it; POST { host, kind, status } reports one answer and gives
  // the new pace back. Kept in memory and saved to data/pace.json, so what it learned stays.
  if (p === "/api/pace") {
    const host = String((req.method === "GET" ? url.searchParams.get("host") : null) || "").slice(0, 80);
    if (req.method === "GET") { const all = await paces(); return send(req, res, 200, host ? { host, pace: freshPace(all[host], Date.now(), 3, host) } : all); }
    if (req.method === "POST") {
      const b = await json(); if (!b || typeof b.host !== "string" || !["ok", "limit", "error"].includes(b.kind)) return send(req, res, 400, { error: "host and kind (ok, limit, error) required" });
      const all = await paces(), h = b.host.slice(0, 80);
      all[h] = nextPace(freshPace(all[h], Date.now(), 3, h), b.kind, b.status ?? null, Date.now(), Number(b.wait_ms) || 0, { parallel: b.parallel, ms: b.ms }); savePaces();
      return send(req, res, 200, { host: h, pace: all[h] });
    }
  }
  // Per-source poll state: GET ?source= says when the source may be read again (ok_now, next_ok_at) with its validators; POST records one poll result and returns the next interval.
  if (p === "/api/source-state") {
    if (req.method === "GET") { const src = url.searchParams.get("source") || ""; return validSource(src) ? send(req, res, 200, getState(db, src)) : send(req, res, 400, { error: "source required" }); }
    if (req.method === "POST") {
      const b = await json(); if (!b || !validSource(b.source) || !Number.isFinite(Number(b.status))) return send(req, res, 400, { error: "source and status required" });
      return send(req, res, 200, recordPoll(db, { source: b.source, status: Number(b.status), etag: b.etag, last_modified: b.last_modified, changed: b.changed, retry_after_s: Number(b.retry_after_s) || 0 }));
    }
  }
  // Everything the extension logs (every request with its status, time and headers, every step, error and pace change), one JSON
  // line each in web-apps/data/logs/extension-YYYY-MM-DD.jsonl, to read when working on it.
  // Sites that told us to slow down (HTTP 429): kept so the apps can show a notice.
  // Ids from other sites, per source (game ids from kerning.gg / msclassicfashion.com ...).

  return null;
}
