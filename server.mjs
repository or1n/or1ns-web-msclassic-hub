// MSClassic hub: one local server (127.0.0.1 only, no dependencies) for the MapleStory apps and the extension.
//   /sin-builder/...  the Sin Builder app (also at /sin-funding/..., the old name)
//   /shared/...       the shared UI and design layer (web-apps/shared)
//   /data/...         read-only data (msclassic/data): icons, knowledge, raw scans
//   /api/...          database API: items, prices, price lists, jobs, icons, scans, rules, cards
//   /__build          build token (pages refresh themselves when code changes)
// Run:  node server.mjs   (the tray starts it; or double-click "Start MSClassic Hub.cmd")
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { formulasServable } from "./lib/formulas-served.mjs";
import { shield, isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { withProfileScope } from "./lib/profile-scope.mjs";
import { storageRoutes, startMirror } from "../../../shared/node/userdir.mjs";
import { STORE as USERSTORE, migratePrefs } from "./lib/prefs-file.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ingestMesoWatch } from "./lib/ingest-mesowatch.mjs";
import { importMeowdbApiFolder } from "./lib/meowdb-market.mjs";
import { relinkToCozyIds } from "./lib/item-index.mjs";
import { rebuildCrates } from "./lib/crate-index.mjs";
import { routeHubDb } from "./routes-hubdb.mjs";
import { dataServable } from "./lib/data-served.mjs";
import { routePrefs } from "./routes-prefs.mjs";
import { routeExport } from "./routes-export.mjs";
import { pruneCatalog } from "./routes-catalog.mjs";
import { routeData, referenceEntry } from "./routes-data.mjs";
import { routeApi, refreshGameVersion } from "./routes-api.mjs";
import { routeMarket, warmMarket } from "./routes-market.mjs";
import { infEntry } from "./routes-market-lib.mjs";
import { snapshot } from "./lib/backup.mjs";
import { backupInWorker } from "./lib/backup-job.mjs";
import { openDb, strayDatabases } from "./lib/db.mjs";
import { createIdempotency } from "./lib/idempotency.mjs";
import { reapStale } from "./lib/job-queue.mjs";
import { logForecasts } from "./lib/forecast-log.mjs";
import { createBuildToken } from "../../../shared/node/build-token.mjs";
import { makeSend, cachedFile, sendStatic, servable, readBody as readBodyShared, writeRefusal } from "../../../shared/node/http.mjs";
import { queryTimer } from "./lib/query-timing.mjs";
import { createSuite, loadApp } from "../../../shared/node/suite-server.mjs";
import { linkedHtml, fileCacheControl } from "../../../shared/node/asset-links.mjs";
import { routeIssueReport } from "../../../shared/node/issue-report.mjs";
import { suiteHost, suitePort, suiteOrigins } from "../../../shared/node/suites.mjs";
import { fixGameIds } from "./lib/game-ids.mjs";
import { bootJobDue, bootJobDone } from "./lib/boot-jobs.mjs";
import { snapshotToday } from "./lib/nx-ledger.mjs";
import { cleanupJunkItems, linkNamePairs, linkAltItems, tidyNeeded, removeNonGameItems } from "./lib/item-cleanup.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { createGameWatch, useRefusedFile } from "./lib/game-watch.mjs";
import { createTokenStore, extTokenRefusal } from "./lib/ext-token.mjs";
import { createAllowedOrigin } from "./lib/origins.mjs";
import { seedSales } from "./lib/seed-sales.mjs";
import { oldHubTarget } from "./lib/app-paths.mjs";
import { syncListingStats } from "./lib/listing-stats.mjs";
import { quarantine } from "./lib/quarantine.mjs";
import { syncCatalogCrates } from "./lib/catalog-crates.mjs";
import { importGameIfNewer, ensureGameTables } from "./lib/game-import.mjs";
import { linkGame } from "./lib/game-link.mjs";
import { ownIcons, ownIconFor } from "./lib/own-icons.mjs";
import { routeGame } from "./routes-game.mjs";
import { checkBody, hasShape, bodyLimit } from "./lib/ingest-shapes.mjs";
import { createCoreRoutes } from "./routes-core.mjs";
import { createIngest } from "./lib/ingest-scan.mjs";
import { createLatestScans } from "./lib/latest-scans.mjs";

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const APPS = resolve(HERE, "..");                  // msclassic/apps
const MSCLASSIC = resolve(APPS, "..");             // msclassic
const DATA = join(HERE, "data");   // the wiki repo holds its data: apps/hub/data
// Maple Watch's recordings folder was called buffwatch: moved once to mwatch (only when mwatch does not exist yet)
try { if (existsSync(join(DATA, "buffwatch")) && !existsSync(join(DATA, "mwatch"))) renameSync(join(DATA, "buffwatch"), join(DATA, "mwatch")); } catch (e) { console.warn("[mwatch] data folder rename failed:", /** @type {any} */ (e)?.message); }                    // the wiki repo holds its data: apps/hub/data
const SHARED = resolve(MSCLASSIC, "..", "shared"); // web-apps/shared
const SIN = join(APPS, "sin-builder");
const LAB = join(APPS, "scroll-lab");
const COMPASS = join(APPS, "market");
const WATCH = join(APPS, "maple-watch");   // Maple Watch: served at /maple-watch/, its maths under /formulas/
const EXT_DIR = join(APPS, "chrome-extensions", "msclassic-market");
{ // A3: one database only. A second msclassic.db inside web-apps means a script or app wrote to the wrong one.
  const stray = strayDatabases(resolve(MSCLASSIC, ".."), join(DATA, "msclassic.db"));
  if (stray.length) { console.error(`[db] refusing to start: another msclassic.db exists (${stray.join(", ")}). Move it out of web-apps.`); process.exit(1); }
}
const db = openDb(join(DATA, "msclassic.db"));
queryTimer.instrument(db);   // B10: every query is timed; the slow ones are logged by shape and the worst few show on /ready
{ // B5: a full snapshot once a day (2 minutes after start, then daily); the newest 3 are kept in data/backups
  const BACKUPS = join(DATA, "backups");
  const PROOF = join(DATA, "logs", "restore-check.json");
  // in a worker thread: the copy, its integrity check and the restore proof would stop the hub answering for seconds
  const take = () => backupInWorker({ live: join(DATA, "msclassic.db"), dir: BACKUPS, proof: PROOF }).then((lines) => lines.forEach((l) => console.log(l)), (e) => console.error("[db] snapshot failed:", e.message));
  setTimeout(take, 120e3).unref();
  setInterval(take, 3600e3).unref();   // checks hourly, snapshots when the newest is a day old
}
{ // D4 NX Ledger: one price per Cash item per day, from the usual prices the hub already holds; a stored day is never taken twice (INSERT OR IGNORE)
  const ledger = () => { try { const r = snapshotToday(db); if (r.added) console.log(`[ledger] ${r.day}: ${r.added} Cash prices stored`); } catch (e) { console.error("[ledger] snapshot failed:", e.message); } };
  setTimeout(ledger, 30e3).unref();
  setInterval(ledger, 3600e3).unref();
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
  ensureGameTables(db);
  const c = importGameIfNewer(db, join(DATA, "game"), { iconDir: join(DATA, "icons", "game") });
  if (c) gameImported = true;
  if (c) console.log(`[game] imported: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(", ")}`);
} catch (e) { console.error("[game] import failed:", e.message); }
if (gameImported || force || bootDue("link-game")) try {
  const r = linkGame(db, { fixGameIds, dataDir: DATA }), g = r.fix;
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
const buildToken = createBuildToken([SIN, LAB, WATCH, SHARED, HERE]);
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
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".webp": "image/webp", ".ico": "image/x-icon", ".md": "text/markdown; charset=utf-8",
};

// Only these pages may call the hub from a browser: the suites' own pages and the extension (lib/origins.mjs).
const allowedOrigin = createAllowedOrigin(SUITE_ORIGINS, EXTENSION_IDS);

const baseSend = makeSend({ allowOrigin: allowedOrigin });
// Every picture address in an answer is moved to the game extract (data/icons/game, data/sprites/skills) when it has it.
const idem = createIdempotency(db);
const send = (req, res, status, body, type, pre = null) => {
  if (req.idemToken) { try { idem.finish(req.idemToken, status, body); } catch (e) { console.error("[idempotency]", /** @type {any} */ (e).message); } req.idemToken = null; }
  return baseSend(req, res, status, status < 400 && body && typeof body === "object" ? ownIcons(body) : body, type, pre);
};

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
    if (/^\/?(icons|sprites)\//.test(rel)) res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");   // pictures change rarely: the browser keeps them
    const ext = extname(file).toLowerCase();
    if (ext === ".html" && req.method === "GET") {   // links to js/css carry the file's fingerprint, so those files can be kept a year
      const page = await linkedHtml(file, root, SHARED);
      res.setHeader("Cache-Control", "no-cache");
      return send(req, res, 200, page.body, TYPES[ext], page);
    }
    if (ext === ".js" || ext === ".mjs" || ext === ".css") {   // kept a year only when ?v is this file's current fingerprint
      const e = await cachedFile(file);
      res.setHeader("Cache-Control", fileCacheControl(file, new URL(req.url, "http://x").searchParams.get("v"), e));
      return send(req, res, 200, e.body, TYPES[ext], e);
    }
    return await sendStatic(req, res, file, s.size, send);
  } catch {
    return send(req, res, 404, { error: "not found" });
  }
}

/** The folder that serves one file under /formulas/ (or an old /hub/ address): Maple Watch's when it has the file, else the hub's. */
function rootFor(/** @type {string} */ dir, /** @type {string} */ rel) {
  const own = join(WATCH, dir), file = safePath(own, rel);
  return file && existsSync(file) ? own : join(HERE, dir);
}

const readBody = (req, limit = MAX_BODY) => (req.bodyPromise ??= readBodyShared(req, limit));   // read once per request: the shape check and the route share it
const DEV_ONLY = new Set(["/__build", "/api/coverage", "/api/coverage-of", "/api/scan-plan"]);

const { ingest } = createIngest({ send, readBody, db, DATA, MSCLASSIC });
const { latestScans } = createLatestScans({ send, DATA });
const coreRoutes = createCoreRoutes({ db, DATA, EXT_DIR, buildToken: () => buildToken(), refreshGameVersion: () => refreshGameVersion(DATA), refreshCrates: () => refreshCrates(), ingest, latestScans });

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
try { refreshGameVersion(DATA); } catch (e) { console.error("[game-version] start-up build failed:", /** @type {any} */ (e).message); }
let seeded = 0; try { seeded = seedSales(DATA); } catch (e) { console.error("[crates] sale seed failed:", /** @type {any} */ (e).message); }
if (seeded || bootDue("crates-sync")) { try { refreshCrates(); bootJobDone(BOOT_FILE, "crates-sync", { version: BOOT_VERSION }); } catch (e) { console.error("[crates] start-up sync failed:", /** @type {any} */ (e).message); } }
// One-time hand-over of what the old saved captures and saved meowdb api answers held into the database (meso.watch sold lists -> sales, meowdb history and
// summaries -> daily_prices / meowdb_market). It runs once ever (the marker never expires); afterwards nothing reads those folders and they can be deleted.
if (bootJobDue(BOOT_FILE, "legacy-capture-import", { version: "final", gapMs: Infinity })) {
  try {
    const m = ingestMesoWatch(db, DATA), w = importMeowdbApiFolder(db, DATA);
    console.log(`[legacy-import] meso.watch sold lists: ${m.files} files, ${m.added} sales filed; meowdb api answers: ${w.files} files for ${w.items} items, ${w.history_rows} history rows, ${w.summaries} summaries (${w.unmatched} not matched to an item)`);
    bootJobDone(BOOT_FILE, "legacy-capture-import", { version: "final" });
  } catch (e) { console.error("[legacy-import] failed, will retry at next start:", /** @type {any} */ (e).message); }
}
// junk items (numbers and menu words read as items) go and male/female pieces get their game ids; a full backup copy is taken first
const tidyItems = () => {
  try {
    const junk = db.prepare("SELECT COUNT(*) AS n FROM items").get();   // (cheap touch: the job only runs when the hub version changed)
    const before = Number(junk.n); if (tidyNeeded(db) || linkAltItems(db, relinkItem, { dry: true }).renamed) console.log(`[cleanup] backup ${snapshot(db, join(DATA, "backups", "pre-cleanup"), { keep: 3 })}`);   // a copy only when something will change
    const l = linkNamePairs(db), c = cleanupJunkItems(db), a = linkAltItems(db, relinkItem);
    if (a.renamed) console.log(`[cleanup] ${a.renamed} "(Alt)" items now carry the game's name`);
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
const gameWatch = createGameWatch({ DATA, hubDir: HERE, log: (/** @type {string} */ m) => console.log(m), afterExtract: () => { importAndLink(true); tidyItems(); refreshGameVersion(DATA); } });

// the hub's own routes; the shared suite server (shared/node/suite-server.mjs) runs the guard, shared files, logs and mounted apps first
const hubHandler = async (req, res) => {
  if (req.url && req.url.startsWith("/api/buffwatch/")) req.url = "/api/mwatch/" + req.url.slice("/api/buffwatch/".length);   // old route names (installed MWatch.exe, old pages): removable one release after MWatch is reinstalled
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
    // a write that carries an Idempotency-Key is applied once: a resend gets the first answer back
    if (req.method === "POST" && req.headers["idempotency-key"]) {
      let raw; try { raw = await readBody(req, hasShape(p) ? bodyLimit(p) : MAX_BODY); } catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: "body too large or unreadable" }); }
      const r = idem.begin(String(req.headers["idempotency-key"]), p, raw);
      if (r.replay) { res.setHeader("Idempotent-Replayed", "true"); return send(req, res, r.replay.status, r.replay.body); }
      if (r.refuse) return send(req, res, r.refuse.status, { error: r.refuse.error });
      req.idemToken = r.token;
    }
    // what the extension posts is shape-checked before any route sees it (the route still reads the original body)
    if (req.method === "POST" && hasShape(p)) {
      let parsed;
      try { const raw = await readBody(req, bodyLimit(p)); parsed = parseJsonSafe(raw && raw.trim() ? raw : "{}"); }
      catch (e) { return send(req, res, /** @type {any} */ (e)?.status === 413 ? 413 : 400, { error: /** @type {any} */ (e)?.status === 413 ? "body too large" : "bad JSON" }); }
      const shape = checkBody(p, parsed);
      if (shape.ok !== true) {
        const error = /** @type {any} */ (shape).error;
        try { quarantine(join(DATA, "quarantine"), { path: p, error, body: parsed, from: String(req.headers.origin || "") }); } catch { /* the 400 still goes out */ }   // kept in a file, never in the database
        return send(req, res, 400, { error });
      }
    }
    if (await coreRoutes.dispatch(req, res, p, { send: (...x) => send(...x), url })) return;   // C12: health, ready, build, Nexon posts, db summary, catalogue, market latest, ingest
    if (await routeIssueReport(req, res, p, { send: (...x) => send(...x), readBody, queueDir: join(DATA, "feedback-queue") })) return;
    const api = await routeApi(req, res, p, url, { db, DATA, watch: gameWatch, extTokens: EXT_TOKENS, send: (...a) => send(...a), shutdown: () => { try { db.close(); } catch { /* closing */ } process.exit(0); } });
    if (api !== null) return;
    const game = await routeGame(req, res, p, url, { db, DATA, send: (...a) => send(...a) });
    if (game !== null) return;
    const hubdb = await routeHubDb(req, res, p, url, { db, DATA, send: (...a) => send(...a), readBody });
    if (hubdb !== null) return;
    if (p.startsWith("/api/storage") && await storageRoutes(req, res, p, USERSTORE, { send: (r, st, b) => send(req, r, st, b), readJson: async (rq) => JSON.parse(await readBody(rq)) })) return;
    const prefsDoc = await routePrefs(req, res, p, url, { send: (...a) => send(...a), readBody });
    if (prefsDoc !== null) return;
    const exported = await routeExport(req, res, p, url, { db, DATA, send: (...a) => send(...a), allowedOrigin, hubVersion: BOOT_VERSION });
    if (exported !== null) return;
    const market = await routeMarket(req, res, p, url, { db, DATA, send: (...a) => send(...a), readBody });
    if (market !== null) return;
    const handled = await routeData(req, res, p, { DATA, send: (...a) => send(...a), readBody, db });
    if (handled !== null) return;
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
    if (p === "/favicon.ico") { res.writeHead(204); return res.end(); }
    if (p === "/wiki" || p === "/maple-watch") { res.writeHead(308, { Location: p + "/" + url.search }); return res.end(); }
    if (p.startsWith("/wiki/")) return await serveFile(req, res, join(HERE, "web"), p.slice("/wiki/".length) || "index.html");
    if (p.startsWith("/maple-watch/")) return await serveFile(req, res, join(WATCH, "web"), p.slice("/maple-watch/".length) || "maple-watch.html");
    if (p === "/hub" || p.startsWith("/hub/")) {   // the old addresses, for bookmarks, MWatch and open tabs
      const rel = p.slice("/hub/".length);
      res.writeHead(308, { Location: oldHubTarget(rel, rel !== "" && rootFor("web", rel) === join(WATCH, "web"), url.search) }); return res.end();
    }
    // only the per-frame video modules are sent to the browser (lib/formulas-served.mjs); the rest of formulas/ is maths that stays on the hub (B9)
    if (p.startsWith("/formulas/")) { const rel = p.slice("/formulas/".length); if (!formulasServable(rel)) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); } return await serveFile(req, res, rootFor("formulas", rel), rel); }
    if (p.startsWith("/data/")) {
      if (!dataServable(p.slice("/data/".length))) return send(req, res, 404, { error: "not found" });
      // an old saved picture address (a page may have kept one) is answered with the game extract's copy when there is one
      const own = ownIconFor(p);
      if (own === null) return send(req, res, 404, { error: "not found" });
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
const nxPortfolio = await loadApp("nx-portfolio", () => import("../nx-portfolio/server.mjs"));
const suite = createSuite({
  name: "msclassic", port: PORT, host: HOST, logDir: join(DATA, "logs"), allowOrigin: allowedOrigin,
  apps: [nxPortfolio],
  fallback: withProfileScope(hubHandler),   // T13: MSC_PROFILE_MODE=cookie gives every browser its own random profile id; off (named) by default
});
queryTimer.onSlow = (shape, ms) => suite.log.warn(`slow query ${Math.round(ms)} ms`, { src: "sql", shape, duration_ms: Math.round(ms) });
// C8: the slow market answers are built in worker threads BEFORE the port opens, so no first request builds them on the main thread (the event loop stays free meanwhile)
await warmMarket(db, DATA, (m) => console.log(m));
// abandoned jobs go back to the queue; once a day the forecasts are written down and the due ones scored (lib/forecast-log.mjs)
setInterval(() => { try { reapStale(db); } catch (e) { console.warn("[jobs]", /** @type {any} */ (e).message); } }, 60000).unref();
const logDay = () => { try { const r = logForecasts(db, infEntry(db, DATA).value); if (r.logged || r.scored) console.log(`[forecast] ${r.logged} logged, ${r.scored} scored`); } catch (e) { console.warn("[forecast]", /** @type {any} */ (e).message); } };
setTimeout(logDay, 60000).unref(); setInterval(logDay, 6 * 3600e3).unref();
await suite.listen();
setTimeout(() => { const t = Date.now(); referenceEntry(DATA).then(() => console.log(`warmed reference in ${Date.now() - t} ms`)).catch(() => {}); }, 3000).unref?.();
console.log(`Data folder: ${DATA}`);
