// C12: the hub's own small routes (health, build, Nexon posts, database summary, catalogue, market latest, ingest) on a route table.
// They were `if` checks in server.mjs; the answers and status codes are the same. The dependencies come in as one object so the table can be
// built without a database (scripts/gen-api.mjs lists it for the API docs).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isHost, clientAddress, deniedSummary } from "../../../shared/node/guard.mjs";
import { loopLag } from "../../../shared/node/loop-lag.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { pageParams, pageOf } from "../../../shared/node/paging.mjs";
import { extensionBuild } from "./routes-extension.mjs";
import { savePost, listPosts, getPost, parseDyeable } from "./lib/nexon-post.mjs";
import { itemIdForName } from "./lib/megaphone.mjs";
import { buildNameIndex, allChanges, PATCH_FIELDS } from "./lib/patch-changes.mjs";
import { readCatalog, mergeCatalog } from "./routes-catalog.mjs";
import { canonicalId, upsertItems, itemsSummary, latestScans as dbLatest } from "./lib/db.mjs";
import { queryTimer } from "./lib/query-timing.mjs";
import { checkBody } from "./lib/ingest-shapes.mjs";

const MAX_BODY = 16 * 1024 * 1024;
/** The same shape check the hub runs on these posts before routing (lib/ingest-shapes.mjs), so the table and the docs agree. @param {string} path */
const shaped = (path) => (/** @type {unknown} */ v) => checkBody(path, v);

/**
 * @param {{ db?: any, DATA?: string, EXT_DIR?: string, buildToken?: () => Promise<string>, refreshGameVersion?: () => void, refreshCrates?: () => any, ingest?: Function, latestScans?: Function }} d
 */
export function createCoreRoutes({ db, DATA = "", EXT_DIR = "", buildToken, refreshGameVersion, refreshCrates, ingest, latestScans } = {}) {
  const jf = (/** @type {string} */ r) => { try { return JSON.parse(readFileSync(join(DATA, r), "utf8")); } catch { return null; } };
  return createRouteTable()
    .add({ method: "GET", path: "/health", summary: "Is the hub alive.", handler: (req, res, c) => c.send(req, res, 200, { ok: true }) })
    .add({ method: "GET", path: "/ready", summary: "Ready = the database answers and its migrations ran; details (schema, uptime, slow queries, denial alerts) only for this PC.", handler: (req, res, c) => {
      let ready = false, schema = null;
      try { schema = db.prepare("PRAGMA user_version").get().user_version; ready = schema > 0 && db.prepare("SELECT 1 AS ok").get().ok === 1; } catch { /* db not usable */ }
      return c.send(req, res, ready ? 200 : 503, isHost(clientAddress(req)) ? { ready, schema, uptime_s: Math.round(process.uptime()), slow_queries: queryTimer.summary(), event_loop: loopLag.summary(), denials: deniedSummary() } : { ready });
    } })
    .add({ method: "GET", path: "/__build", summary: "Build token: pages refresh themselves when code changes (this PC only).", handler: async (req, res, c) => c.send(req, res, 200, { token: await buildToken?.() }) })
    .add({ method: "GET", path: "/api/extension/build", summary: "The Chrome extension's build info (version and file fingerprint).", handler: async (req, res, c) => c.send(req, res, 200, await extensionBuild(EXT_DIR)) })
    .add({ method: "POST", path: "/api/nexon/post", limit: 4 * 1024 * 1024, body: shaped("/api/nexon/post"), summary: "File a Nexon news or general post captured by the extension.", handler: (req, res, c) => {
      const r = savePost(DATA, c.body); let crates = null;
      if (r.changed) { try { refreshGameVersion?.(); } catch (e) { console.error("[nexon] game version pass failed:", /** @type {any} */ (e).message); } }
      if (r.changed) { try { crates = refreshCrates?.(); } catch (e) { console.error("[nexon] crate pass failed:", /** @type {any} */ (e).message); } }
      return c.send(req, res, 200, { ok: true, changed: r.changed, crates: crates ? { sales: crates.sales, crates: crates.crates } : null });
    } })
    .add({ method: "GET", path: "/api/nexon/posts", summary: "Saved Nexon posts (kind, q, limit).", handler: (req, res, c) => { const q = c.url.searchParams; return c.send(req, res, 200, { posts: listPosts(DATA, { kind: q.get("kind"), q: q.get("q"), limit: Number(q.get("limit")) || 50 }) }); } })
    .add({ method: "GET", path: "/api/nexon/changes", summary: "Patch changes read from the Nexon posts (type, kind, domain, since, entity_id, q; paged).", handler: (req, res, c) => {
      const q = c.url.searchParams;
      const sk = jf("reference/skills-catalog.json")?.skills || [];
      const index = buildNameIndex({ items: db.prepare("SELECT id, name FROM items WHERE game_id IS NOT NULL").all(), skills: sk.map((/** @type {any} */ x, /** @type {number} */ i) => ({ id: i, name: x.name })), npcs: jf("game/npcs.json") || [], quests: jf("game/quests.json") || [], maps: jf("game/maps.json") || [], mobs: jf("game/mobs.json") || [], jobs: [...new Set(sk.map((/** @type {any} */ x) => x.job))] });
      const want = (/** @type {string} */ k) => q.get(k) || null, text = (want("q") || "").toLowerCase(), limit = Math.min(Math.max(Number(q.get("limit")) || 200, 1), 1000), skip = Math.max(Number(q.get("offset")) || 0, 0);
      const all = allChanges(DATA, index).filter((r) => (!want("type") || r.type === want("type")) && (!want("kind") || r.entity_kind === want("kind")) && (!want("domain") || r.domain === want("domain")) && (!want("since") || r.date >= /** @type {string} */ (want("since"))) && (!want("entity_id") || String(r.entity_id) === want("entity_id")) && (!text || r.text.toLowerCase().includes(text) || (r.entity || "").toLowerCase().includes(text) || (r.subject || "").toLowerCase().includes(text)));
      const counts = {}; for (const r of all) counts[r.type] = (counts[r.type] || 0) + 1;
      return c.send(req, res, 200, { total: all.length, counts, rows: all.slice(skip, skip + limit).map((r) => Object.fromEntries(PATCH_FIELDS.map((k) => [k, /** @type {any} */ (r)[k] ?? null]))) });
    } })
    .add({ method: "GET", path: "/api/nexon/dyeable", summary: "Items the latest Dyeable post names, matched to hub items.", handler: (req, res, c) => {
      const post = listPosts(DATA, { kind: "general-post", q: "Dyeable" })[0]; const full = post && getPost(DATA, "general-post", post.id);
      const names = full ? parseDyeable(full.text) : []; const items = names.map((name) => ({ name, item_id: itemIdForName(db, name) }));
      return c.send(req, res, 200, { updated: full?.live_date || null, url: full?.url || null, count: items.length, matched: items.filter((i) => i.item_id).length, items });
    } })
    .add({ method: "GET", path: "/api/nexon/post/:kind(news|general-post)/:id(\\d+)", summary: "One saved Nexon post.", handler: (req, res, c) => { const j = getPost(DATA, c.params.kind, c.params.id); return c.send(req, res, j ? 200 : 404, j || { error: "no such post" }); } })
    .add({ method: "GET", path: "/api/db/summary", summary: "Counts of items by kind.", handler: (req, res, c) => c.send(req, res, 200, itemsSummary(db)) })
    .add({ method: "GET", path: "/api/db/latest", summary: "The latest scan per item (paged).", handler: (req, res, c) => { const rows = dbLatest(db), loopback = isHost(clientAddress(req)), pg = pageOf(rows, pageParams(c.url, { loopback, defaultLimit: 100, maxLoopback: 1000 }), { budgetBytes: loopback ? 4 * 1024 * 1024 : 256 * 1024 }); return c.send(req, res, 200, { scans: pg.items, total: pg.total, next_cursor: pg.next_cursor }); } })
    .add({ method: "GET", path: "/api/catalog", summary: "The item catalogue (paged: 5000 default, 20000 at most on this PC, 100 from elsewhere).", handler: async (req, res, c) => {
      const cat = await readCatalog(DATA), loopback = isHost(clientAddress(req)), pg = pageOf(cat.items, pageParams(c.url, { loopback, defaultLimit: 5000, maxLoopback: 20000 }), { budgetBytes: loopback ? 8 * 1024 * 1024 : 256 * 1024 });
      return c.send(req, res, 200, { format: cat.format, items: pg.items, total: pg.total, next_cursor: pg.next_cursor });
    } })
    .add({ method: "POST", path: "/api/catalog", limit: MAX_BODY, body: shaped("/api/catalog"), summary: "Merge catalogue items; only items the game files know are kept.", handler: async (req, res, c) => {
      const body = c.body;
      if (!body || !Array.isArray(body.items)) return c.send(req, res, 400, { error: "expected { items: [...] }" });
      try { upsertItems(db, body.items); } catch (e) { console.error("db catalog", /** @type {any} */ (e).message); }   // first: the hub refuses what the game files do not have
      const have = new Set(db.prepare("SELECT id FROM items").all().map((/** @type {any} */ r) => Number(r.id)));
      const cat = await mergeCatalog(DATA, body.items.filter((/** @type {any} */ x) => have.has(canonicalId(db, Number(x?.id)))));
      return c.send(req, res, 200, { ok: true, count: cat.items.length });
    } })
    .add({ method: "GET", path: "/api/market/latest", summary: "The latest saved cozy.markets scans.", handler: async (req, res, c) => { await latestScans?.(req, res, c.url); } })
    .add({ method: "POST", path: "/api/ingest", limit: MAX_BODY, body: shaped("/api/ingest"), summary: "Save one extension scan (format msclassic-market-v3) under data/cozy-markets/items.", handler: async (req, res) => { await ingest?.(req, res); } });
}
