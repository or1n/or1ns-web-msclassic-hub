// MSClassic hub: one local server (127.0.0.1 only, no dependencies) for the MapleStory apps and the extension.
//   /sin-builder/...  the Sin Builder app (also at /sin-funding/..., the old name)
//   /shared/...       the shared UI and design layer (web-apps/shared)
//   /data/...         read-only data (msclassic/data): icons, knowledge, raw scans
//   /api/...          database API: items, prices, price lists, jobs, icons, scans, rules, cards
//   /__build          build token (pages refresh themselves when code changes)
// Run:  node server.mjs   (the tray starts it; or double-click "Start MSClassic Hub.cmd")
import { createServer } from "node:http";
import { shield } from "../../../shared/node/guard.mjs";
import { storageRoutes, startMirror } from "../../../shared/node/userdir.mjs";
import { STORE as USERSTORE, migratePrefs } from "./lib/prefs-file.mjs";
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
import { parseBeauty } from "./lib/beauty.mjs";
import { rebuildFashion, buildLooksCatalog } from "./lib/fashion.mjs";
import { routeHubDb } from "./routes-hubdb.mjs";
import { readCatalog, mergeCatalog } from "./routes-catalog.mjs";
import { routeData } from "./routes-data.mjs";
import { routeApi } from "./routes-api.mjs";
import { routeMarket } from "./routes-market.mjs";
import { openDb, upsertItems, insertScan, itemsSummary, latestScans as dbLatest } from "./lib/db.mjs";
import { categoryFor } from "./lib/categories.mjs";
import { createBuildToken } from "../../../shared/node/build-token.mjs";
import { routeIssueReport } from "../../../shared/node/issue-report.mjs";
import { REPOS } from "../../../shared/js/report-bug.mjs";

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const APPS = resolve(HERE, "..");                  // msclassic/apps
const MSCLASSIC = resolve(APPS, "..");             // msclassic
const DATA = join(HERE, "data");                    // the wiki repo holds its data: apps/hub/data
const SHARED = resolve(MSCLASSIC, "..", "shared"); // web-apps/shared
const SIN = join(APPS, "sin-funding");
const LAB = join(APPS, "scroll-lab");
const COMPASS = join(APPS, "market-compass");
const EXT_DIR = join(APPS, "chrome-extensions", "msclassic-market");
const db = openDb(join(DATA, "msclassic.db"));
try { const rl = relinkToCozyIds(db); if (rl.moved + rl.merged) console.log(`items moved to their cozy.markets id: ${rl.moved}, merged: ${rl.merged}`); } catch (e) { console.error("relink to cozy ids failed:", e.message); }
// ClassicRank fashion (worn Cash Shop items): read at start, then every hour
import("./lib/classicrank.mjs").then(({ refreshWorn }) => { const go = () => refreshWorn(db, { log: (m) => console.warn(m) }).catch((e) => console.warn("classicrank:", e.message)); setTimeout(go, 15000); setInterval(go, 3600e3 + 5000); });
migratePrefs(db);   // your settings now live in your AppData (prefs-file.mjs); the old database rows are copied once
const buildToken = createBuildToken([SIN, LAB, SHARED, HERE]);
const PORT = Number(process.env.PORT) || 8770;
const HOST = "127.0.0.1";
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
  if (origin.startsWith("chrome-extension://")) return origin;
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function send(req, res, status, body, type = "application/json; charset=utf-8") {
  const origin = allowedOrigin(req.headers.origin);
  const headers = {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Allow-Private-Network"] = "true";
  }
  res.writeHead(status, headers);
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// Files under a root only; `..` and absolute paths are refused.
function safePath(root, rel) {
  const file = normalize(join(root, rel));
  return file.startsWith(root + sep) ? file : null;
}

async function serveFile(req, res, root, rel) {
  const file = safePath(root, rel);
  if (!file) return send(req, res, 403, { error: "forbidden" });
  try {
    const s = await stat(file);
    if (!s.isFile()) return send(req, res, 404, { error: "not found" });
    return send(req, res, 200, await readFile(file), TYPES[extname(file).toLowerCase()] || "application/octet-stream");
  } catch {
    return send(req, res, 404, { error: "not found" });
  }
}

function readBody(req) {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { fail(new Error("body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", fail);
  });
}

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "scan";

// Saves one extension scan. Each item goes under data/cozy-markets/items/<id>/ so every item has its own history.
async function ingest(req, res) {
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (err) { return send(req, res, 400, { error: "bad JSON: " + err.message }); }
  if (!body || body.format !== "msclassic-market-v3" || !Array.isArray(body.items)) {
    return send(req, res, 400, { error: "expected format msclassic-market-v3 with an items array" });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const saved = [];
  for (const item of body.items) {
    const id = Number(item.item_id);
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
async function latestScans(req, res) {
  const root = join(DATA, "cozy-markets", "items");
  let ids = [];
  try { ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* no scans yet */ }
  const items = [];
  for (const id of ids) {
    const dir = join(root, id);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
    if (!files.length) continue;
    const latest = JSON.parse(await readFile(join(dir, files[files.length - 1]), "utf8"));
    items.push({ item_id: Number(id), file: files[files.length - 1], scans: files.length, record: latest });
  }
  return send(req, res, 200, { items });
}


// NX Portfolio keeps its own server (8766, its own profiles and data) but is opened here at /nx-portfolio/ with the other
// MSClassic apps: the hub passes requests through, and starts that server once when it is not running.
const CASH_PORT = 8766;
let cashStarting = null;
async function startCash() {
  if (!cashStarting) cashStarting = (async () => {
    const { spawn } = await import("node:child_process");
    spawn(process.execPath, [join(APPS, "cash-portfolio", "server.mjs")], { cwd: join(APPS, "cash-portfolio"), detached: true, stdio: "ignore", windowsHide: true }).unref();
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 300)); try { await fetch(`http://127.0.0.1:${CASH_PORT}/__pid`); return; } catch { /* not yet */ } }
  })().finally(() => { cashStarting = null; });
  return cashStarting;
}
async function proxyCash(req, res, path) {
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
  const go = () => fetch(`http://127.0.0.1:${CASH_PORT}${path}`, { method: req.method, headers: { "content-type": req.headers["content-type"] || "application/json", "x-cash-app": req.headers["x-cash-app"] || "" }, body });
  let r;
  try { r = await go(); } catch { await startCash(); try { r = await go(); } catch (e) { return send(req, res, 502, { error: "NX Portfolio server did not start: " + e.message }); } }
  const buf = Buffer.from(await r.arrayBuffer());
  res.writeHead(r.status, { "Content-Type": r.headers.get("content-type") || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(buf);
}

const server = createServer(async (req, res) => {
  if (shield(req, res)) return;   // privacy headers, robots.txt, no scrapers, human-pace limit for anyone but this PC
  try {
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== HOST && host !== "localhost") return send(req, res, 403, { error: "use 127.0.0.1" });
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const p = decodeURIComponent(url.pathname);

    if (p === "/nx-portfolio") { res.writeHead(302, { Location: "/nx-portfolio/" }); return res.end(); }
    if (p.startsWith("/nx-portfolio/")) return await proxyCash(req, res, url.pathname.slice("/nx-portfolio".length) + url.search);
    if (req.method === "OPTIONS") return send(req, res, 204, "", "text/plain");
    if (req.method === "GET" && p === "/health") return send(req, res, 200, { ok: true, port: PORT, data: DATA });
    if (req.method === "GET" && p === "/__build") return send(req, res, 200, { token: await buildToken() });
    if (req.method === "GET" && p === "/api/extension/build") return send(req, res, 200, await extensionBuild(EXT_DIR));
    if (req.method === "POST" && p === "/api/research/capture") {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
      const dir = await saveCapture(body, DATA);
      const report = [`Saved ${Math.round((String(body.html || "").length) / 1024)} KB of HTML, ${Array.isArray(body.sources) ? body.sources.length : 0} script/style files and ${Math.round(String(body.text || "").length / 1024)} KB of text`];
      try { if (db) { const r = ingestMesoWatch(db, DATA); if (r.added) report.push(`meso.watch sold lists: ${r.added} new sales filed`); } } catch { /* sales are re-read from the captures next time */ }
      try { if (db && /item-db[/]all/.test(String(body.url))) { const rows = parseItemIndex(body.text || ""); report.push(`Item index: ${rows.length} items read, ${applyItemIndex(db, rows)} filed in the Wiki`); const links = parseItemLinks(body.html || ""); if (links.length) report.push(`${links.length} item page links read, ${applyItemLinks(db, links)} meowdb ids saved`); const rl = relinkToCozyIds(db); if (rl.moved + rl.merged) report.push(`${rl.moved} items moved to their cozy.markets id, ${rl.merged} merged`); } } catch { /* optional */ }
      try { const n = buildReference(DATA); report.push(`Readable reference pages rebuilt (${n.length})`); } catch { /* the capture itself is kept; the readable copy is rebuilt next time */ }
      try {
        if (/nexon[.]com[/]maplestory[/](news[/]sale|general-post)[/]/.test(String(body.url))) {
          const r = rebuildCrates(DATA);
          if (r) report.push(`Cash shop understood: ${r.sales} sales, ${r.crates} crate runs, ${r.items} crate items with release dates and rates`);
        }
      } catch (e) { report.push("Sale page not understood: " + e.message); }
      try {
        if (/msclassicfashion[.]com/.test(String(body.url)) && Array.isArray(body.sources)) {
          // the site keeps its game data in script files: save the ones that carry it, then read them (as text) into items, crates and beauty periods
          const dir = join(DATA, "reference", "fashion-bundles"); await mkdir(dir, { recursive: true });
          let kept = 0;
          for (const s of body.sources) if (s.kind === "script" && /rateBps|"slot":"face"|resourceId/.test(s.text || "")) { await writeFile(join(dir, String(s.url).split("/").pop().split("?")[0]), s.text); kept++; }
          if (kept) { const r = rebuildFashion(DATA); const n = buildLooksCatalog(DATA); rebuildCrates(DATA); report.push(`msclassicfashion understood: ${r.items} cosmetic items, ${r.crates} crates, ${r.beauty} beauty lists, ${n} hair and face styles`); }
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
    const api = routeApi(req, res, p, url, { db, send: (...a) => send(...a), shutdown: () => { try { db.close(); } catch { /* closing */ } process.exit(0); } });
    if (api !== null) return;
    const hubdb = await routeHubDb(req, res, p, url, { db, DATA, send: (...a) => send(...a) });
    if (hubdb !== null) return;
    if (p.startsWith("/api/storage") && await storageRoutes(req, res, p, USERSTORE, { send: (r, st, b) => send(req, r, st, b), readJson: async (rq) => JSON.parse(await readBody(rq)) })) return;
    const market = await routeMarket(req, res, p, url, { db, DATA, send: (...a) => send(...a), readBody });
    if (market !== null) return;
    const handled = await routeData(req, res, p, { DATA, send: (...a) => send(...a), readBody, db });
    if (handled !== null) return;
    if (req.method === "GET" && p === "/api/db/summary") return send(req, res, 200, itemsSummary(db));
    if (req.method === "GET" && p === "/api/db/latest") return send(req, res, 200, { scans: dbLatest(db) });
    if (req.method === "GET" && p === "/api/catalog") return send(req, res, 200, await readCatalog(DATA));
    if (req.method === "POST" && p === "/api/catalog") {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
      if (!body || !Array.isArray(body.items)) return send(req, res, 400, { error: "expected { items: [...] }" });
      const cat = await mergeCatalog(DATA, body.items);
      try { upsertItems(db, body.items); } catch (e) { console.error("db catalog", e.message); }
      return send(req, res, 200, { ok: true, count: cat.items.length });
    }
    if (req.method === "GET" && p === "/api/market/latest") return await latestScans(req, res);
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
    if (p.startsWith("/data/")) return await serveFile(req, res, DATA, p.slice("/data/".length));
    return send(req, res, 404, { error: "not found" });
  } catch (err) {
    console.error(err);
    send(req, res, 500, { error: err.message });
  }
});

startMirror(USERSTORE);
server.listen(PORT, HOST, () => {
  console.log(`MSClassic hub: http://${HOST}:${PORT}`);
  console.log(`Data folder: ${DATA}`);
});
