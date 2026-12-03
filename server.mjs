// MSClassic hub: one local server (127.0.0.1 only, no dependencies) for the MapleStory apps.
//   /sin-funding/...  the sin funding apps (planner, workbook)
//   /shared/...       the shared UI and design layer (web-apps/shared)
//   /data/...         read-only data (msclassic/data)
//   POST /api/ingest  the Chrome extension sends a scan here; it is saved under data/cozy-markets/
//   GET  /health      status
// Run:  node server.mjs   (or double-click "Start MSClassic Hub.cmd")
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat, readdir } from "node:fs/promises";
import { extensionBuild, saveCapture } from "./routes-extension.mjs";
import { readCatalog, mergeCatalog } from "./routes-catalog.mjs";
import { routeData } from "./routes-data.mjs";
import { routeApi } from "./routes-api.mjs";
import { openDb, upsertItems, insertScan, itemsSummary, latestScans as dbLatest } from "./lib/db.mjs";
import { join, extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const APPS = resolve(HERE, "..");                 // msclassic/apps
const MSCLASSIC = resolve(APPS, "..");            // msclassic
const DATA = join(MSCLASSIC, "data");             // msclassic/data
const SHARED = resolve(MSCLASSIC, "..", "shared"); // web-apps/shared
const SIN = join(APPS, "sin-funding");
const db = openDb(join(MSCLASSIC, "data", "msclassic.db"));
const EXT_DIR = resolve(MSCLASSIC, "apps", "chrome-extensions", "msclassic-market");
const PORT = Number(process.env.PORT) || 8770;
const HOST = "127.0.0.1";
const MAX_BODY = 8 * 1024 * 1024;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webp": "image/webp", ".ico": "image/x-icon",
};

// Only these pages may call the hub from a browser (the Chrome extension, cozy.markets, and this PC's apps).
function allowedOrigin(origin) {
  if (!origin) return null;
  if (origin === "https://cozy.markets" || origin === "https://meso.watch") return origin;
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
      upsertItems(db, [{ id, name: item.item_name, category: item.category, last_scanned: record.captured_at, listings: (item.listings || []).length, source: body.source || null }]);
      insertScan(db, { itemId: id, windowLabel: body.window || "24 hours", windowSeconds: body.window_seconds || 86400, capturedAt: body.captured_at || stamp, source: body.source || null, rawFile: file.slice(DATA.length + 1).split(sep).join("/"), filter: body.filter || null, listings: item.listings || [] });
    } catch (dbErr) { console.error("db", dbErr.message); }
    saved.push(file.slice(MSCLASSIC.length + 1));
  }
  return send(req, res, 200, { ok: true, saved });
}

// Latest 24-hour scan of every item, for the planner and workbook pages.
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

const server = createServer(async (req, res) => {
  try {
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== HOST && host !== "localhost") return send(req, res, 403, { error: "use 127.0.0.1" });
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const p = decodeURIComponent(url.pathname);

    if (req.method === "OPTIONS") return send(req, res, 204, "", "text/plain");
    if (req.method === "GET" && p === "/health") return send(req, res, 200, { ok: true, port: PORT, data: DATA });
    if (req.method === "GET" && p === "/api/extension/build") return send(req, res, 200, await extensionBuild(EXT_DIR));
    if (req.method === "POST" && p === "/api/research/capture") {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (err) { return send(req, res, 400, { error: "bad JSON" }); }
      const dir = await saveCapture(body, DATA);
      return send(req, res, 200, { ok: true, saved: dir.slice(MSCLASSIC.length + 1) });
    }
    const api = routeApi(req, res, p, url, { db, send: (...a) => send(...a), shutdown: () => { try { db.close(); } catch {} process.exit(0); } });
    if (api !== null) return;
    const handled = await routeData(req, res, p, { DATA, send: (...a) => send(...a), readBody });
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

    if (p === "/") {
      return send(req, res, 200,
        `<!doctype html><meta charset="utf-8"><title>MSClassic hub</title><body style="font:16px system-ui;background:#111;color:#eee;padding:24px">
        <h1>MSClassic hub</h1><ul>
        <li><a href="/sin-funding/planner.html">Thief planner</a></li>
        <li><a href="/sin-funding/workbook.html">Assassin workbook</a></li>
        <li><a href="/health">Health</a></li></ul></body>`, "text/html; charset=utf-8");
    }
    if (p.startsWith("/sin-funding/")) return await serveFile(req, res, SIN, p.slice("/sin-funding/".length) || "index.html");
    if (p.startsWith("/shared/")) return await serveFile(req, res, SHARED, p.slice("/shared/".length));
    if (p.startsWith("/data/")) return await serveFile(req, res, DATA, p.slice("/data/".length));
    return send(req, res, 404, { error: "not found" });
  } catch (err) {
    console.error(err);
    send(req, res, 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MSClassic hub: http://${HOST}:${PORT}`);
  console.log(`Data folder: ${DATA}`);
});
