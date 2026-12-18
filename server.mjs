// MSClassic hub: one local server (127.0.0.1 only, no dependencies) for the MapleStory apps and the extension.
//   /sin-builder/...  the Sin Builder app (also at /sin-funding/..., the old name)
//   /shared/...       the shared UI and design layer (web-apps/shared)
//   /data/...         read-only data (msclassic/data): icons, knowledge, raw scans
//   /api/...          database API: items, prices, price lists, jobs, icons, scans, rules, cards
//   /__build          build token (pages refresh themselves when code changes)
// Run:  node server.mjs   (the tray starts it; or double-click "Start MSClassic Hub.cmd")
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { createServer } from "node:http";
import { shield, isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { storageRoutes, startMirror } from "../../../shared/node/userdir.mjs";
import { STORE as USERSTORE, migratePrefs } from "./lib/prefs-file.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { readFile, writeFile, mkdir, stat, readdir } from "node:fs/promises";
import { join, extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { extensionBuild, saveCapture } from "./routes-extension.mjs";
import { buildReference } from "./lib/reference.mjs";
import { ingestMesoWatch } from "./lib/ingest-mesowatch.mjs";
import { parseItemIndex, applyItemIndex, parseItemLinks, applyItemLinks, relinkToCozyIds } from "./lib/item-index.mjs";
import { parseNpcShops, npcPrices } from "./lib/npc-shops.mjs";
import { parsePriceChart, parseChartNotes } from "./lib/meowdb-chart.mjs";
import { parseCrafting } from "./lib/crafting.mjs";
import { rebuildCrates } from "./lib/crate-index.mjs";
import { savePost, listPosts, getPost, parseDyeable } from "./lib/nexon-post.mjs";
import { itemIdForName } from "./lib/megaphone.mjs";
import { buildNameIndex, allChanges, PATCH_FIELDS } from "./lib/patch-changes.mjs";
import { parseBeauty } from "./lib/beauty.mjs";
import { rebuildFashion, buildLooksCatalog } from "./lib/fashion.mjs";
import { routeHubDb } from "./routes-hubdb.mjs";
import { readCatalog, mergeCatalog, pruneCatalog } from "./routes-catalog.mjs";
import { routeData, referenceEntry } from "./routes-data.mjs";
import { routeApi } from "./routes-api.mjs";
import { routeMarket, warmMarket } from "./routes-market.mjs";
import { snapshot, snapshotDue, autoSnapshots, recordRestoreCheck, restoreProof } from "./lib/backup.mjs";
import { openDb, canonicalId, strayDatabases, upsertItems, insertScan, itemsSummary, latestScans as dbLatest } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { createBuildToken } from "../../../shared/node/build-token.mjs";
import { makeSend, servable, readBody as readBodyShared, writeRefusal } from "../../../shared/node/http.mjs";
import { createSuite } from "../../../shared/node/suite-server.mjs";
import { pageParams, pageOf, cursorAt } from "../../../shared/node/paging.mjs";
import { routeIssueReport } from "../../../shared/node/issue-report.mjs";
import { REPOS } from "../../../shared/js/report-bug.mjs";
import { suiteHost, suitePort, suiteOrigins } from "../../../shared/node/suites.mjs";
import { fixGameIds } from "./lib/game-ids.mjs";
import { bootJobDue, bootJobDone } from "./lib/boot-jobs.mjs";
import { cleanupJunkItems, linkNamePairs, linkAltItems, removeNonGameItems } from "./lib/item-cleanup.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { createGameWatch, useRefusedFile } from "./lib/game-watch.mjs";
import { createTokenStore, extTokenRefusal } from "./lib/ext-token.mjs";
import { syncListingStats } from "./lib/listing-stats.mjs";
import { quarantine } from "./lib/quarantine.mjs";
import { createDebounced } from "./lib/debounced.mjs";
import { syncCatalogCrates } from "./lib/catalog-crates.mjs";
import { importGameIfNewer } from "./lib/game-import.mjs";
import { linkGame } from "./lib/game-link.mjs";
import { ownIcons, ownIconFor } from "./lib/own-icons.mjs";
import { routeGame } from "./routes-game.mjs";
import { checkBody, hasShape } from "./lib/ingest-shapes.mjs";

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const APPS = resolve(HERE, "..");                  // msclassic/apps
const MSCLASSIC = resolve(APPS, "..");             // msclassic
const DATA = join(HERE, "data");                    // the wiki repo holds its data: apps/hub/data
const SHARED = resolve(MSCLASSIC, "..", "shared"); // web-apps/shared
const SIN = join(APPS, "sin-builder");
const LAB = join(APPS, "scroll-lab");
const COMPASS = join(APPS, "market");
const EXT_DIR = join(APPS, "chrome-extensions", "msclassic-market");
{ // A3: one database only. A second msclassic.db inside web-apps means a script or app wrote to the wrong one.
  const stray = strayDatabases(resolve(MSCLASSIC, ".."), join(DATA, "msclassic.db"));
  if (stray.length) { console.error(`[db] refusing to start: another msclassic.db exists (${stray.join(", ")}). Move it out of web-apps.`); process.exit(1); }
}
const db = openDb(join(DATA, "msclassic.db"));
{ // B5: a full snapshot once a day (2 minutes after start, then daily); the newest 7 are kept in data/backups
  const BACKUPS = join(DATA, "backups");
  const PROOF = join(DATA, "logs", "restore-check.json");
  const prove = () => { try { const s = autoSnapshots(BACKUPS)[0]; if (s) { const r = recordRestoreCheck(s.file, PROOF); console.log(`[db] restore check ${r.ok ? "ok" : "FAILED"} (${s.file.split(/[\\/]/).pop()})`); } } catch (e) { console.error("[db] restore check failed:", e.message); } };
  const take = () => { try { if (snapshotDue(BACKUPS)) { console.log(`[db] snapshot ${snapshot(db, BACKUPS)}`); prove(); } else if (!restoreProof(PROOF).ok) prove(); } catch (e) { console.error("[db] snapshot failed:", e.message); } };
  setTimeout(take, 120e3).unref();
  setInterval(take, 3600e3).unref();   // checks hourly, snapshots when the newest is a day old
}
// G11: the heavy passes below run at start only when due (new hub version, an hour since the last run, or MSC_BOOT_JOBS=force); the tray restarts the hub on any file change
const BOOT_FILE = join(DATA, "boot-jobs.json"), BOOT_VERSION = readFileSync(join(HERE, "VERSION"), "utf8").trim();
const bootDue = (/** @type {string} */ name) => bootJobDue(BOOT_FILE, name, { version: BOOT_VERSION });
if (bootDue("relink-cozy")) {
  try { const rl = relinkToCozyIds(db); if (rl.moved + rl.merged) console.log(`items moved to their cozy.markets id: ${rl.moved}, merged: ${rl.merged}`); bootJobDone(BOOT_FILE, "relink-cozy", { version: BOOT_VERSION }); } catch (e) { console.error("relink to cozy ids failed:", e.message); }
}
// The real Classic item id for every item (meowdb icon id, else kerning.gg by name) and each site's id for it (item_ids)
// The game client's own data (data/game, from tools/wz): imported when the files are newer than the last import; then every hub item
// is linked to its game item (duplicates merged, missing items made, item_stats linked, one item per game id)
const importAndLink = (force = false) => {
let gameImported = false;
try {
  const c = importGameIfNewer(db, join(DATA, "game"), { iconDir: join(DATA, "icons", "game") });
  if (c) gameImported = true;
  if (c) console.log(`[game] imported: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(", ")}`);
} catch (e) { console.error("[game] import failed:", e.message); }
if (gameImported || force || bootDue("link-game")) try {
  const r = linkGame(db, { fixGameIds }), g = r.fix;
  if (g && g.changed + g.cleared + g.moved + g.dropped + g.icons) console.log(`[db] game ids: ${g.set} set, ${g.changed} corrected, ${g.cleared} cleared; meso.watch rows moved ${g.moved}, dropped ${g.dropped}; icons reset ${g.icons}`);
  if (r.merged.merged.length + r.created.created) console.log(`[game] duplicates merged ${r.merged.merged.length}; hub items made for game items ${r.created.created}`);
  if (r.merged.ambiguous.length || !r.guards.unique) console.warn(`[game] needs a look: ${r.merged.ambiguous.length} ambiguous game ids${r.guards.unique ? "" : "; " + r.guards.why}`);
  bootJobDone(BOOT_FILE, "link-game", { version: BOOT_VERSION });
} catch (e) { console.error("[db] game id fix failed:", e.message); }
};
importAndLink(false);
// ClassicRank fashion (worn Cash Shop items): read at start, then every hour
import("./lib/classicrank.mjs").then(({ refreshWorn }) => { const go = () => refreshWorn(db, { log: (/** @type {string} */ m) => console.warn(m) }).catch((e) => console.warn("classicrank:", e.message)); setTimeout(go, 15000); setInterval(go, 3600e3 + 5000); });
migratePrefs(db);   // your settings now live in your AppData (prefs-file.mjs); the old database rows are copied once
const buildToken = createBuildToken([SIN, LAB, SHARED, HERE]);
const PORT = Number(process.env.PORT) || suitePort("msclassic");
const HOST = suiteHost();
// Browser pages that may call the hub from this PC: the three suites only (from shared/apps.json), not any local port.
const SUITE_ORIGINS = new Set(["msclassic", "personal", "monoframe"].flatMap(suiteOrigins));
// Only these extensions may call the hub (G4). The built-in id is MSClassic Market Export loaded unpacked from
// msclassic/apps/chrome-extensions/msclassic-market (an unpacked id follows the folder path: if the id changes, add it in MSC_EXTENSION_IDS, comma list).
const EXTENSION_IDS = new Set(["fnpfhjijmfndeijgpllfjjjoihepbcoi", ...(process.env.MSC_EXTENSION_IDS || "").split(",").map((s) => s.trim()).filter(Boolean)]);
const MAX_BODY = 16 * 1024 * 1024;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webp": "image/webp", ".ico": "image/x-icon", ".md": "text/markdown; charset=utf-8",
};

// Only these pages may call the hub from a browser: the sites the extension runs on, the extension itself, and apps on this PC.
function allowedOrigin(origin) {
  if (!origin) return null;
  if (["https://cozy.markets", "https://meso.watch", "https://meowdb.com", "https://cdn.meowdb.com", "https://kerning.gg", "https://msclassicfashion.com", "https://henesys.gg", "https://www.g2g.com"].includes(origin)) return origin;
  if (origin.startsWith("chrome-extension://")) return EXTENSION_IDS.has(origin.slice(19)) ? origin : null;
  return SUITE_ORIGINS.has(origin) ? origin : null;
}

const baseSend = makeSend({ allowOrigin: allowedOrigin });
// Every picture address in an answer is moved to the game extract (data/icons/game, data/sprites/skills) when it has it.
const send = (req, res, status, body, type, pre = null) => baseSend(req, res, status, status < 400 && body && typeof body === "object" ? ownIcons(body) : body, type, pre);

// Files under a root only; `..` and absolute paths are refused.
function safePath(root, rel) {
  const file = normalize(join(root, rel));
  return file.startsWith(root + sep) ? file : null;
}

async function serveFile(req, res, root, rel) {
  const file = safePath(root, rel);
  if (!file) return send(req, res, 403, { error: "forbidden" });
  if (!servable(file.slice(root.length))) return send(req, res, 404, { error: "not found" });
  try {
    const s = await stat(file);
    if (!s.isFile()) return send(req, res, 404, { error: "not found" });
    return send(req, res, 200, await readFile(file), TYPES[extname(file).toLowerCase()] || "application/octet-stream");
  } catch {
    return send(req, res, 404, { error: "not found" });
  }
}

const readBody = (req) => (req.bodyPromise ??= readBodyShared(req, MAX_BODY));   // read once per request: the shape check and the route share it
const DEV_ONLY = new Set(["/__build", "/api/coverage", "/api/coverage-of", "/api/scan-plan"]);

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "scan";

// Saves one extension scan. Each item goes under data/cozy-markets/items/<id>/ so every item has its own history.
async function ingest(req, res) {
  let body;
  try { body = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
  if (!body || body.format !== "msclassic-market-v3" || !Array.isArray(body.items)) {
    return send(req, res, 400, { error: "expected format msclassic-market-v3 with an items array" });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const saved = [];
  for (const item of body.items) {
    const id = canonicalId(db, Number(item.item_id));   // a cozy.markets id that was merged into another item files there
    if (!Number.isInteger(id) || id <= 0) continue;
    const dir = join(DATA, "cozy-markets", "items", String(id));
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${stamp}-${slug(item.item_name)}.json`);
    const record = { format: "msclassic-market-v3", source: "cozy.markets", window: body.window || "24 hours", captured_at: body.captured_at || stamp, item };
    await writeFile(file, JSON.stringify(record, null, 2) + "\n", "utf8");
    try {
      upsertItems(db, [{ id, name: item.item_name, level: item.level ?? null, site_sub: item.site_sub ?? null, category: item.category || categoryFor({ siteCategory: item.site_category, siteSub: item.site_sub, name: item.item_name }), site_category: item.site_category ?? null, last_scanned: record.captured_at, listings: (item.listings || []).length, source: body.source || null }]);
      insertScan(db, { itemId: id, windowLabel: body.window || "24 hours", windowSeconds: body.window_seconds || 86400, capturedAt: body.captured_at || stamp, source: body.source || null, rawFile: file.slice(DATA.length + 1).split(sep).join("/"), filter: body.filter || null, listings: item.listings || [] });
    } catch (dbErr) { console.error("db", dbErr.message); }
    saved.push(file.slice(MSCLASSIC.length + 1));
  }
  return send(req, res, 200, { ok: true, saved });
}

// Latest 24-hour scan of every item, for the pages that still read the raw archive.
// B3: the newest scan file of every item, found once per 15 s (a directory walk of thousands of folders), then read page by page
let latestIndexCache = { at: 0, rows: /** @type {Array<{ id: string, dir: string, file: string, scans: number }>} */ ([]) };
async function latestIndex() {
  if (Date.now() - latestIndexCache.at < 15000) return latestIndexCache.rows;
  const root = join(DATA, "cozy-markets", "items");
  let ids = [];
  try { ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* no scans yet */ }
  const rows = [];
  for (const id of ids) {
    const dir = join(root, id), files = (await readdir(dir)).filter((x) => x.endsWith(".json")).sort();
    if (files.length) rows.push({ id, dir, file: files[files.length - 1], scans: files.length });
  }
  rows.sort((p, q) => Number(p.id) - Number(q.id) || p.id.localeCompare(q.id));
  latestIndexCache = { at: Date.now(), rows };
  return rows;
}

/** GET /api/market/latest?limit=&cursor=: { items, total, next_cursor }. Pages of up to 2000 items on this PC (default 200), 100 for anyone else, and a byte budget (4 MiB here, 256 KiB elsewhere). */
async function latestScans(req, res, url) {
  const loopback = isHost(clientAddress(req)), budget = loopback ? 4 * 1024 * 1024 : 256 * 1024;
  const { limit, offset } = pageParams(url, { loopback, defaultLimit: 200, maxLoopback: 2000 });
  const rows = await latestIndex(), items = []; let bytes = 2, i = offset;
  for (; i < rows.length && items.length < limit; i++) {
    const r = rows[i], record = JSON.parse(await readFile(join(r.dir, r.file), "utf8")), one = { item_id: Number(r.id), file: r.file, scans: r.scans, record }, n = JSON.stringify(one).length + 1;
    if (items.length && bytes + n > budget) break;
    items.push(one); bytes += n;
  }
  return send(req, res, 200, { items, total: rows.length, next_cursor: i < rows.length ? cursorAt(i) : null });
}

// B10: the capture passes that scan every saved capture run once after a burst of captures, not once per capture (each took 15-40 s and blocked the whole hub)
/** Rebuilds the crate files from the saved nexon.com pages, then makes sure the NX Portfolio catalog has every crate (new ones are added with their items and game item ids). */
const refreshCrates = () => {
  const r = rebuildCrates(DATA);
  if (r && db) {
    try {
      const s = syncCatalogCrates(db, DATA);
      if (s.changed) { console.log(`[crates] added to the NX catalog: ${s.added.join(", ")}`); if (s.ambiguous.length) console.warn(`[crates] same name, several cash items: ${s.ambiguous.join("; ")}`); if (s.missing.length) console.warn(`[crates] not in the game files: ${s.missing.join(", ")}`); rebuildCrates(DATA); }
    } catch (e) { console.error("[crates] catalog sync failed:", /** @type {any} */ (e).message); }
  }
  return r;
};
// the crates announced on nexon.com are in the NX Portfolio catalog (checked at each new hub version and after every sale page capture)
if (bootDue("crates-sync")) { try { refreshCrates(); bootJobDone(BOOT_FILE, "crates-sync", { version: BOOT_VERSION }); } catch (e) { console.error("[crates] start-up sync failed:", /** @type {any} */ (e).message); } }
// junk items (numbers and menu words read as items) go and male/female pieces get their game ids; a full backup copy is taken first
const tidyItems = () => {
  try {
    const junk = db.prepare("SELECT COUNT(*) AS n FROM items").get();   // (cheap touch: the job only runs when the hub version changed)
    const before = Number(junk.n); const copy = snapshot(db, join(DATA, "backups", "pre-cleanup"), { keep: 3 }); console.log(`[cleanup] backup ${copy}`);
    const l = linkNamePairs(db), c = cleanupJunkItems(db), a = linkAltItems(db, relinkItem);
    const gone = removeNonGameItems(db, (all) => { const dir = join(DATA, "archive"); mkdirSync(dir, { recursive: true }); const f = join(dir, `removed-non-game-items-${new Date().toISOString().slice(0, 10)}.json`); writeFileSync(f, JSON.stringify(all)); console.log(`[cleanup] archive of what is removed: ${f}`); });
    console.log(`[cleanup] not in the game files: ${gone.removed} items removed with ${gone.rows} rows`);
    const have = new Set(db.prepare("SELECT id FROM items").all().map((r) => Number(r.id)));
    pruneCatalog(DATA, have).then((n) => { if (n) console.log(`[cleanup] catalogue file: ${n} entries dropped (no such item any more)`); }, (e) => console.error("[cleanup] catalogue prune failed:", e.message));
    console.log(`[cleanup] (Alt)/(Test): ${a.linked} given a game item, ${a.merged} merged into the item of that name, ${a.left.length} left`); console.log(`[cleanup] items ${before}: ${c.deleted} junk deleted, ${c.kept.length} kept (still referenced), ${l.linked} game ids linked`);
    if (c.kept.length) console.warn(`[cleanup] kept: ${c.kept.map((k) => `${k.id} ${k.name}`).join("; ")}`);
    bootJobDone(BOOT_FILE, "item-cleanup", { version: BOOT_VERSION });
  } catch (e) { console.error("[cleanup] failed:", /** @type {any} */ (e).message); }
};
if (bootDue("item-cleanup")) tidyItems();
// the game files are the truth: what the sites show that they lack is remembered (and offered to the user), and a new extract re-imports and tidies everything
useRefusedFile(join(DATA, "game", "refused-items.json"));
// D1: the notable stats of every listing and sale, filed as rows with the item's game range; in small steps so the hub stays responsive (the first run fills the history)
{
  const stepStats = () => {
    let next = 60000;
    try { const r = syncListingStats(db, { batch: 1500, maxBatches: 1 }); if (r.scanned) { next = 40; if (r.rows) console.log(`[stats] ${r.rows} listing stats filed (${r.scanned} rows read)`); } } catch (e) { console.error("[stats] failed:", /** @type {any} */ (e).message); next = 300000; }
    setTimeout(stepStats, next).unref?.();
  };
  setTimeout(stepStats, 20000).unref?.();
}
const EXT_TOKENS = createTokenStore(join(DATA, "ext-tokens.json"));
const gameWatch = createGameWatch({ DATA, hubDir: HERE, log: (/** @type {string} */ m) => console.log(m), afterExtract: () => { importAndLink(true); tidyItems(); } });
const passDone = (name) => (/** @type {number} */ ms, /** @type {any} */ err) => { if (err) console.error(`[capture] ${name} failed:`, err.message); else if (ms > 1000) console.warn(`[capture] ${name} took ${ms} ms`); };
const mesoPass = createDebounced(() => { const r = ingestMesoWatch(db, DATA); if (r.added) console.log(`[capture] meso.watch sold lists: ${r.added} new sales filed`); }, { onDone: passDone("meso.watch pass") });
const referencePass = createDebounced(() => { buildReference(DATA); }, { onDone: passDone("readable reference pages") });

// the hub's own routes; the shared suite server (shared/node/suite-server.mjs) runs the guard, shared files, logs and mounted apps first
const hubHandler = async (req, res) => {
  if (shield(req, res)) return;   // privacy headers, robots.txt, no scrapers, human-pace limit for anyone but this PC
  try {
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== HOST && host !== "localhost") return send(req, res, 403, { error: "use 127.0.0.1" });
    const refused = writeRefusal(req, allowedOrigin);
    if (refused) return send(req, res, 403, { error: refused });
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const p = decodeURIComponent(url.pathname);
    // a write from the Chrome extension must carry this device's token (MSC_EXT_TOKEN=off turns it off)
    { const why = extTokenRefusal(req, p, EXT_TOKENS); if (why) return send(req, res, 401, { error: why }); }

    if (req.method === "OPTIONS") return send(req, res, 204, "", "text/plain");
    // A7: build, coverage and scan-plan tools are for development: only this PC (or MSC_DEV=1) gets them
    if (DEV_ONLY.has(p) && !(isHost(clientAddress(req)) || process.env.MSC_DEV === "1")) return send(req, res, 404, { error: "not found" });
    // what the extension posts is shape-checked before any route sees it (the route still reads the original body)
    if (req.method === "POST" && hasShape(p)) {
      let parsed;
      try { const raw = await readBody(req); parsed = parseJsonSafe(raw && raw.trim() ? raw : "{}"); }
      catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: /** @type {any} */ (e)?.status === 413 ? "body too large" : "bad JSON" }); }
      const shape = checkBody(p, parsed);
      if (shape.ok !== true) {
        const error = /** @type {any} */ (shape).error;
        try { quarantine(join(DATA, "quarantine"), { path: p, error, body: parsed, from: String(req.headers.origin || "") }); } catch { /* the 400 still goes out */ }   // kept in a file, never in the database
        return send(req, res, 400, { error });
      }
    }
    if (req.method === "GET" && p === "/health") return send(req, res, 200, { ok: true });   // alive
    if (req.method === "GET" && p === "/ready") {   // B4: ready = the database answers and its migrations ran; details only for this PC
      let ready = false, schema = null;
      try { schema = db.prepare("PRAGMA user_version").get().user_version; ready = schema > 0 && db.prepare("SELECT 1 AS ok").get().ok === 1; } catch { /* db not usable */ }
      return send(req, res, ready ? 200 : 503, isHost(clientAddress(req)) ? { ready, schema, uptime_s: Math.round(process.uptime()) } : { ready });
    }
    if (req.method === "GET" && p === "/__build") return send(req, res, 200, { token: await buildToken() });
    if (req.method === "GET" && p === "/api/extension/build") return send(req, res, 200, await extensionBuild(EXT_DIR));
    if (req.method === "POST" && p === "/api/nexon/post") {
      let b; try { b = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
      const r = savePost(DATA, b); let crates = null;
      if (r.changed) { try { crates = refreshCrates(); } catch (e) { console.error("[nexon] crate pass failed:", /** @type {any} */ (e).message); } }
      return send(req, res, 200, { ok: true, changed: r.changed, crates: crates ? { sales: crates.sales, crates: crates.crates } : null });
    }
    if (req.method === "GET" && p === "/api/nexon/posts") { const q = new URL(req.url, "http://x").searchParams; return send(req, res, 200, { posts: listPosts(DATA, { kind: q.get("kind"), q: q.get("q"), limit: Number(q.get("limit")) || 50 }) }); }
    if (req.method === "GET" && p === "/api/nexon/changes") {
      const q = new URL(req.url, "http://x").searchParams, jf = (/** @type {string} */ r) => { try { return JSON.parse(readFileSync(join(DATA, r), "utf8")); } catch { return null; } };
      const sk = jf("reference/skills-catalog.json")?.skills || [];
      const index = buildNameIndex({ items: db.prepare("SELECT id, name FROM items WHERE game_id IS NOT NULL").all(), skills: sk.map((/** @type {any} */ s, /** @type {number} */ i) => ({ id: i, name: s.name })), npcs: jf("game/npcs.json") || [], quests: jf("game/quests.json") || [], maps: jf("game/maps.json") || [], mobs: jf("game/mobs.json") || [], jobs: [...new Set(sk.map((/** @type {any} */ s) => s.job))] });
      const want = (/** @type {string} */ k) => q.get(k) || null, text = (want("q") || "").toLowerCase(), limit = Math.min(Math.max(Number(q.get("limit")) || 200, 1), 1000), skip = Math.max(Number(q.get("offset")) || 0, 0);
      const all = allChanges(DATA, index).filter((r) => (!want("type") || r.type === want("type")) && (!want("kind") || r.entity_kind === want("kind")) && (!want("domain") || r.domain === want("domain")) && (!want("since") || r.date >= /** @type {string} */ (want("since"))) && (!want("entity_id") || String(r.entity_id) === want("entity_id")) && (!text || r.text.toLowerCase().includes(text) || (r.entity || "").toLowerCase().includes(text) || (r.subject || "").toLowerCase().includes(text)));
      const counts = {}; for (const r of all) counts[r.type] = (counts[r.type] || 0) + 1;
      return send(req, res, 200, { total: all.length, counts, rows: all.slice(skip, skip + limit).map((r) => Object.fromEntries(PATCH_FIELDS.map((k) => [k, /** @type {any} */ (r)[k] ?? null]))) });
    }
    if (req.method === "GET" && p === "/api/nexon/dyeable") {
      const post = listPosts(DATA, { kind: "general-post", q: "Dyeable" })[0]; const full = post && getPost(DATA, "general-post", post.id);
      const names = full ? parseDyeable(full.text) : []; const items = names.map((name) => ({ name, item_id: itemIdForName(db, name) }));
      return send(req, res, 200, { updated: full?.live_date || null, url: full?.url || null, count: items.length, matched: items.filter((i) => i.item_id).length, items });
    }
    const np = /^\/api\/nexon\/post\/(news|general-post)\/(\d+)$/.exec(p);
    if (req.method === "GET" && np) { const j = getPost(DATA, np[1], np[2]); return send(req, res, j ? 200 : 404, j || { error: "no such post" }); }
    if (req.method === "POST" && p === "/api/research/capture") {
      let body;
      try { body = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
      const dir = await saveCapture(body, DATA);
      const report = [`Saved ${Math.round((String(body.html || "").length) / 1024)} KB of HTML, ${Array.isArray(body.sources) ? body.sources.length : 0} script/style files and ${Math.round(String(body.text || "").length / 1024)} KB of text`];
      mesoPass.trigger();   // the sales are filed once, a little after the captures stop (a pass scans every saved capture)
      try { if (db && /item-db[/]all/.test(String(body.url))) { const rows = parseItemIndex(body.text || ""); report.push(`Item index: ${rows.length} items read, ${applyItemIndex(db, rows)} filed in the Wiki`); const links = parseItemLinks(body.html || ""); if (links.length) report.push(`${links.length} item page links read, ${applyItemLinks(db, links)} meowdb ids saved`); const rl = relinkToCozyIds(db); if (rl.moved + rl.merged) report.push(`${rl.moved} items moved to their cozy.markets id, ${rl.merged} merged`); } } catch { /* optional */ }
      referencePass.trigger();   // the readable copy is rebuilt once after the burst, not once per capture
      try {
        if (/nexon[.]com[/]maplestory[/](news[/]sale|general-post)[/]/.test(String(body.url))) {
          const r = refreshCrates();
          if (r) report.push(`Cash shop understood: ${r.sales} sales, ${r.crates} crate runs, ${r.items} crate items with release dates and rates`);
        }
      } catch (e) { report.push("Sale page not understood: " + e.message); }
      try {
        if (/msclassicfashion[.]com/.test(String(body.url)) && Array.isArray(body.sources)) {
          // the site keeps its game data in script files: save the ones that carry it, then read them (as text) into items, crates and beauty periods
          const dir = join(DATA, "reference", "fashion-bundles"); await mkdir(dir, { recursive: true });
          let kept = 0;
          for (const s of body.sources) if (s.kind === "script" && /rateBps|"slot":"face"|resourceId/.test(s.text || "")) { await writeFile(join(dir, String(s.url).split("/").pop().split("?")[0]), s.text); kept++; }
          if (kept) { const r = rebuildFashion(DATA); const n = buildLooksCatalog(DATA); refreshCrates(); report.push(`msclassicfashion understood: ${r.items} cosmetic items, ${r.crates} crates, ${r.beauty} beauty lists, ${n} hair and face styles`); }
        }
      } catch (e) { report.push("msclassicfashion not understood: " + e.message); }
      try {
        if (/msclassicfashion[.]com[/]en[/]beauty/.test(String(body.url))) {
          const rows = parseBeauty(body.text || "");
          if (rows.length) { const file = join(DATA, "reference", "looks-available.json"); const have = await readFile(file, "utf8").then(JSON.parse, () => ({ rows: [] })); const starters = have.rows.filter((r) => r.source === "starter"); const older = have.rows.filter((r) => r.source !== "starter" && !rows.some((x) => x.source === r.source && x.period === r.period && x.kind === r.kind && x.gender === r.gender)); await writeFile(file, JSON.stringify({ updated_at: new Date().toISOString(), source: body.url, rows: [...starters, ...older.filter((r) => r.source === "mystery"), ...rows] })); report.push(`Hair and face styles understood: ${rows.length} (${rows.filter((r) => r.source === "signature").length} Signature, ${rows.filter((r) => r.source === "mystery").length} Mystery)`); }
        }
      } catch (e) { report.push("Beauty page not understood: " + e.message); }
      try {
        if (/meowdb[.]com[/]msclassic[/]crafting[/]?$/.test(String(body.url).split("?")[0])) {
          const page = JSON.parse(await readFile(join(DATA, "reference", "meowdb.com", "pages", "crafting.json"), "utf8")), recipes = parseCrafting(page.text);
          if (recipes.length) { await writeFile(join(DATA, "reference", "crafting.json"), JSON.stringify({ captured_at: page.captured_at, source: page.url, recipes })); report.push(`Crafting understood: ${recipes.length} recipes in ${new Set(recipes.map((r) => r.discipline)).size} disciplines`); }
        }
      } catch (e) { report.push("Crafting not understood: " + e.message); }
      try {
        if (/npc-shops[/]?$/.test(String(body.url).split("?")[0])) {
          const page = JSON.parse(await readFile(join(DATA, "reference", "meowdb.com", "pages", "npc-shops.json"), "utf8")), shops = parseNpcShops(page.text);
          await writeFile(join(DATA, "reference", "npc-shops.json"), JSON.stringify({ captured_at: page.captured_at, source: page.url, shops, cheapest: npcPrices(shops) }));
          report.push(`NPC shops understood: ${shops.length} shops, ${shops.reduce((a, x) => a + x.items.length, 0)} items with prices`);
        }
      } catch (e) { report.push("NPC shops not understood: " + e.message); }
      try {
        db.prepare("INSERT INTO captures (site, url, title, reason, path, net_calls, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(String(body.site || "unknown"), body.url ?? null, body.title ?? null, body.reason ?? null, dir.slice(MSCLASSIC.length + 1).split(sep).join("/"), Array.isArray(body.net) ? body.net.length : 0, new Date().toISOString());
      } catch (e) { console.error("db capture", e.message); }
      report.push("Recorded in the hub database");
      return send(req, res, 200, { ok: true, saved: dir.slice(MSCLASSIC.length + 1), report });
    }
    if (await routeIssueReport(req, res, p, { send: (...x) => send(...x), readBody, queueDir: join(DATA, "feedback-queue"), repos: REPOS })) return;
    const api = await routeApi(req, res, p, url, { db, DATA, watch: gameWatch, extTokens: EXT_TOKENS, send: (...a) => send(...a), shutdown: () => { try { db.close(); } catch { /* closing */ } process.exit(0); } });
    if (api !== null) return;
    const game = routeGame(req, res, p, url, { db, DATA, send: (...a) => send(...a) });
    if (game !== null) return;
    const hubdb = await routeHubDb(req, res, p, url, { db, DATA, send: (...a) => send(...a) });
    if (hubdb !== null) return;
    if (p.startsWith("/api/storage") && await storageRoutes(req, res, p, USERSTORE, { send: (r, st, b) => send(req, r, st, b), readJson: async (rq) => JSON.parse(await readBody(rq)) })) return;
    const market = await routeMarket(req, res, p, url, { db, DATA, send: (...a) => send(...a), readBody });
    if (market !== null) return;
    const handled = await routeData(req, res, p, { DATA, send: (...a) => send(...a), readBody, db });
    if (handled !== null) return;
    if (req.method === "GET" && p === "/api/db/summary") return send(req, res, 200, itemsSummary(db));
    if (req.method === "GET" && p === "/api/db/latest") { const rows = dbLatest(db), loopback = isHost(clientAddress(req)), pg = pageOf(rows, pageParams(url, { loopback, defaultLimit: 100, maxLoopback: 1000 }), { budgetBytes: loopback ? 4 * 1024 * 1024 : 256 * 1024 }); return send(req, res, 200, { scans: pg.items, total: pg.total, next_cursor: pg.next_cursor }); }
    if (req.method === "GET" && p === "/api/catalog") return send(req, res, 200, await readCatalog(DATA));
    if (req.method === "POST" && p === "/api/catalog") {
      let body;
      try { body = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
      if (!body || !Array.isArray(body.items)) return send(req, res, 400, { error: "expected { items: [...] }" });
      try { upsertItems(db, body.items); } catch (e) { console.error("db catalog", e.message); }   // first: the hub refuses what the game files do not have
      const have = new Set(db.prepare("SELECT id FROM items").all().map((r) => Number(r.id)));
      const cat = await mergeCatalog(DATA, body.items.filter((x) => have.has(canonicalId(db, Number(x?.id)))));
      return send(req, res, 200, { ok: true, count: cat.items.length });
    }
    if (req.method === "GET" && p === "/api/market/latest") return await latestScans(req, res, url);
    if (req.method === "POST" && p === "/api/ingest") return await ingest(req, res);
    if (req.method !== "GET") return send(req, res, 405, { error: "method not allowed" });

    if (p === "/") { res.writeHead(302, { Location: "/sin-builder/" }); return res.end(); }   // the first app of the suite; the hub has no page of its own
    for (const prefix of ["/sin-builder/", "/sin-funding/"]) {
      if (p === prefix.slice(0, -1)) { res.writeHead(302, { Location: prefix }); return res.end(); }
      if (p.startsWith(prefix)) return await serveFile(req, res, SIN, p.slice(prefix.length) || "index.html");
    }
    if (p === "/scroll-lab") { res.writeHead(302, { Location: "/scroll-lab/" }); return res.end(); }
    if (p.startsWith("/scroll-lab/")) return await serveFile(req, res, LAB, p.slice("/scroll-lab/".length) || "index.html");
    if (p === "/compass") { res.writeHead(302, { Location: "/compass/" }); return res.end(); }
    if (p.startsWith("/compass/")) return await serveFile(req, res, COMPASS, p.slice("/compass/".length) || "index.html");
    if (p === "/hub") { res.writeHead(302, { Location: "/hub/" }); return res.end(); }
    if (p.startsWith("/hub/")) return await serveFile(req, res, join(HERE, "web"), p.slice("/hub/".length) || "index.html");
    if (p.startsWith("/formulas/")) return await serveFile(req, res, join(HERE, "formulas"), p.slice("/formulas/".length));
    if (p.startsWith("/shared/")) return await serveFile(req, res, SHARED, p.slice("/shared/".length));
    if (p.startsWith("/data/")) {
      // an old saved picture address (a page may have kept one) is answered with the game extract's copy when there is one
      const own = ownIconFor(p);
      if (own && own !== p) return await serveFile(req, res, DATA, own.slice("/data/".length));
      return await serveFile(req, res, DATA, p.slice("/data/".length));
    }
    return send(req, res, 404, { error: "not found" });
  } catch (err) {
    req.suite?.log.error(`${req.method} ${req.url} failed`, { err });
    send(req, res, 500, { error: "Something went wrong on the server; it is in the log." });
  }
};

startMirror(USERSTORE);
// One server for every MSClassic app: the hub's pages and API, NX Portfolio under /nx-portfolio/ (no ports of their own).
process.env.SUITE_PORT = String(PORT);   // the mounted apps check the Host against this port
const { handler: cashHandler } = await import("../nx-portfolio/server.mjs");
const suite = createSuite({
  name: "msclassic", port: PORT, host: HOST, logDir: join(DATA, "logs"), allowOrigin: allowedOrigin,
  apps: [{ prefix: "nx-portfolio", handler: cashHandler }],
  fallback: hubHandler,
});
await suite.listen();
// build the slow market answers in the background, so the first page after a start is not the one that waits
warmMarket(db, DATA, (m) => console.log(m));
setTimeout(() => { const t = Date.now(); referenceEntry(DATA).then(() => console.log(`warmed reference in ${Date.now() - t} ms`)).catch(() => {}); }, 3000).unref?.();
console.log(`Data folder: ${DATA}`);
