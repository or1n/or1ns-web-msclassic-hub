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
export let PACES = null, paceT = null;
export const PACE_FILE = new URL("./data/pace.json", import.meta.url);
export async function paces() { if (!PACES) { try { PACES = JSON.parse(await rfPace(PACE_FILE, "utf8")); } catch { PACES = {}; } } return PACES; }
export function savePaces() { clearTimeout(paceT); paceT = setTimeout(() => wfPace(PACE_FILE, JSON.stringify(PACES, null, 1)).catch(() => {}), 1000); }
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { canonicalId, knownItemId, skipUnknown, upsertItems, insertPricePoints, latestPriceList, createJob, getJob, listJobs, upsertItemStats, itemStatsFor, itemStatsForRows, overview, nameKey, saveExternalIds, externalIds } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { fitCalibration } from "./lib/market-calibration.mjs";
import { getPrefs, setPref } from "./lib/prefs-file.mjs";
import { buildInflation } from "./lib/market-inflation.mjs";
import { refreshWorn, wornByGameId, saveFashionPage } from "./lib/classicrank.mjs";
import { ownIcons } from "./lib/own-icons.mjs";
import { memo } from "./lib/memo.mjs";
import { createDbWorkerPool } from "../../../shared/node/db-worker.mjs";
import { cashInsights } from "./lib/cash-insights.mjs";
import { insightsWithPictures } from "./lib/game-pictures.mjs";
import { saveMegaphone, megaphoneFor, megaphoneAll, megaphoneHistory } from "./lib/megaphone.mjs";
import { fileMegaphoneFeed } from "./lib/megaphone-feed.mjs";
import { marketByType } from "./lib/market-by-type.mjs";
import { scrollUsage } from "./lib/scroll-usage.mjs";
import { variantData } from "./lib/variants-data.mjs";
import { relinkItem } from "./lib/item-index.mjs";
import { readVersioned, writeVersioned } from "../../../shared/node/versioned-json.mjs";
export const STATE_LOCKS = new Map();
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
export const TTL = 600000;
/** Memoised builds (lib/memo.mjs): shared by the routes and by the warm-up at hub start. */
/** C8: the first build (nothing stored yet) and ?refresh=1 run here; every later expiry is rebuilt in a worker thread while the old answer is served. */
export const pool = createDbWorkerPool({ max: 2, timeoutMs: 120000 });
const JOBS = new URL("./lib/market-jobs.mjs", import.meta.url);
/** @param {any} db @param {string} fn @param {any[]} args @param {() => any} sync */
const offThread = (db, fn, args, sync) => () => { const file = typeof db.location === "function" ? db.location() : null; return file ? pool.run({ file, module: JOBS, fn, args }) : Promise.resolve().then(sync); };
const onBgError = (/** @type {string} */ what) => (/** @type {Error} */ e) => console.warn(`background rebuild of ${what} failed: ${e.message}`);
export const infEntry = (db, DATA, refresh = false) => memo.getSwr("inflation", { ttl: TTL, volatile: ["updated", "updated_at"], refresh }, () => ownIcons(buildInflation(db, DATA)), offThread(db, "inflationJob", [DATA], () => ownIcons(buildInflation(db, DATA))), { onError: onBgError("inflation") });
export const infBest = (db, DATA, refresh = false) => memo.get("inflation-best", { ttl: TTL, volatile: ["updated", "updated_at"], refresh }, () => { const { updated, lastDay, tax, best, buyWindow } = infEntry(db, DATA, refresh).value; return { updated, lastDay, tax, best, buyWindow }; });
export const calEntry = (db, refresh = false) => memo.getSwr("calibration", { ttl: TTL, volatile: ["updated_at"], refresh }, () => fitCalibration(db), offThread(db, "calibrationJob", [], () => fitCalibration(db)), { onError: onBgError("calibration") });
export const cashEntry = (db, DATA) => memo.get("cash-insights", { ttl: 120000, volatile: ["at"] }, () => {
  const forecast = new Map((infEntry(db, DATA).value.items || []).map((o) => [String(o.name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), { f30: o.f30, call: o.call30?.call, why: o.call30?.why, lo: o.f30lo ?? null, hi: o.f30hi ?? null, gain30Pct: o.gain30Pct ?? null, perDay: o.rate?.day ?? null, up: o.analog?.up ?? null }]));
  return ownIcons(insightsWithPictures(db, cashInsights({ db, DATA, holdings: activeHoldings(DATA), forecast })));
});
/** Builds the slow answers in the background after the hub starts (never blocks start). */
/** @param {any} db @param {string} DATA @param {(m: string) => void} [log] */
export async function warmMarket(db, DATA, log = (_m) => {}) {
  // C8: the two heavy first builds run in worker threads, so the hub answers requests while it starts; the sync build stays the fallback
  const file = typeof db.location === "function" ? db.location() : null;
  for (const [name, key, fn, args, opts] of /** @type {[string, string, string, any[], any][]} */ ([
    ["inflation", "inflation", "inflationJob", [DATA], { ttl: TTL, volatile: ["updated", "updated_at"] }],
    ["calibration", "calibration", "calibrationJob", [], { ttl: TTL, volatile: ["updated_at"] }],
  ])) {
    const t = Date.now();
    try {
      if (file) { const value = await pool.run({ file, module: JOBS, fn, args }); memo.get(key, { ...opts, refresh: true }, () => value); }
      else if (key === "inflation") infEntry(db, DATA); else calEntry(db);
      log(`warmed ${name} in ${Date.now() - t} ms`);
    } catch (e) { log(`warm ${name} failed: ${e.message}`); }
  }
  for (const [name, fn] of /** @type {[string, () => any][]} */ ([["inflation-best", () => infBest(db, DATA)], ["cash-insights", () => cashEntry(db, DATA)]])) {
    const t = Date.now(); try { fn(); log(`warmed ${name} in ${Date.now() - t} ms`); } catch (e) { log(`warm ${name} failed: ${e.message}`); }
  }
}

export const PREF_KEYS = new Set(["theme", "nav", "shape", "cursor", "livereload", "collapsed", "cursorScale", "sinState", "labState", "gender"]);
export const SOURCE_HOSTS = new Set(["cozy.markets", "meso.watch", "meowdb.com", "www.g2g.com"]);

// The page an app should open for a job. Only the sites we read are allowed, and only https.
export function jobOpenUrl(job) {
  const p = job.params || {};
  let base = null;
  if (["list-prices", "page", "equip-db", "meso-price"].includes(job.kind)) base = p.url;
  if (job.kind === "cozy-history") base = `https://cozy.markets/items/${Number((p.ids || [])[0]) || 0}`;
  if (job.kind === "items-scan") base = `https://cozy.markets/items/${Number((p.ids || [])[0]) || 0}`;
  if (job.kind === "chart-data") base = `https://cozy.markets/items/${Number((p.ids || [])[0]) || 1}`;
  if (job.kind === "mesowatch-scan") base = "https://meso.watch/";
  if (["nx-history", "nx-snapshot", "scroll-data"].includes(job.kind)) base = "https://cozy.markets/";
  if (job.kind === "card-scan") base = `https://meowdb.com/msclassic/item-db/${Number((p.meowdb_ids || [])[0]) || 0}`;
  if (job.kind === "history-scan") base = `https://meowdb.com/msclassic/item-db/${Number((p.meowdb_ids || [])[0]) || 0}`;
  if (!base) return null;
  const u = new URL(base);
  if (u.protocol !== "https:" || !SOURCE_HOSTS.has(u.hostname)) return null;
  u.hash = `msc-job=${job.id}`;
  return u.toString();
}

export const PNG_FULL = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** True when the bytes start with the full 8-byte PNG signature. */
export const isPng = (buf) => buf.length >= 8 && PNG_FULL.every((b, i) => buf[i] === b);
export const PREF_VALUE_MAX = 2 * 1024 * 1024;   // one saved setting (an app's state is a JSON string) may not be larger than this
export const BULK_ICON_MAX = 64 * 1024;          // one icon in a bulk post, decoded
export const PNG = [0x89, 0x50, 0x4e, 0x47], GIF = [0x47, 0x49, 0x46, 0x38];
export function imageExt(buf) {
  if (PNG.every((b, i) => buf[i] === b)) return "png";
  if (GIF.every((b, i) => buf[i] === b)) return "gif";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

// name key -> item id for price points from sites without our ids. Rebuilt only when the items table changed (count, highest id, total name length)
// or after a minute, instead of reading every item on every post.
export const NAME_MAP = { db: null, fp: "", at: 0, map: new Map() };
export function nameToId(db) {
  const fp = JSON.stringify(db.prepare("SELECT COUNT(*) c, MAX(id) m, SUM(LENGTH(name)) l FROM items").get());
  if (NAME_MAP.db === db && NAME_MAP.fp === fp && Date.now() - NAME_MAP.at < 60000) return NAME_MAP.map;
  const map = new Map();
  for (const r of db.prepare("SELECT id, name FROM items ORDER BY id").all()) { const k = nameKey(r.name); if (!map.has(k)) map.set(k, r.id); }
  Object.assign(NAME_MAP, { db, fp, at: Date.now(), map });
  return map;
}

/** Adds game ids to data/icons/meowdb/_missing.json (ids cdn.meowdb.com has no icon for); returns how many are listed now. */
export async function addMeowdbMissing(DATA, ids) {
  const dir = join(DATA, "icons", "meowdb"); await mkdir(dir, { recursive: true });
  const file = join(dir, "_missing.json"); let miss = []; try { miss = JSON.parse(await readFile(file, "utf8")); } catch { /* new */ }
  const all = [...new Set([...miss, ...ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)])];
  await writeFile(file, JSON.stringify(all)); return all.length;
}

/** Read-only market routes on the route table (documented in docs/API-ROUTE-TABLE.md). */
export const JSON_UTF8 = "application/json; charset=utf-8";
export const isObj = (/** @type {any} */ v) => v && typeof v === "object" && !Array.isArray(v);
