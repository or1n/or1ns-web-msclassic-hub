import { cols, pickCols } from "./lib/fields.mjs";
// App-facing read API: every MSClassic web app and the extension read items, prices and categories from here.
// All answers come from the SQLite database (data/msclassic.db). Read-only except /api/shutdown (local only).
const STARTED = new Date().toISOString();

function median(nums) {
  const s = nums.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function routeApi(req, res, p, url, { db, send, shutdown }) {
  if (req.method === "GET" && p === "/api/version") {
    return send(req, res, 200, { name: "msclassic-hub", started_at: STARTED, pid: process.pid, node: process.version });
  }
  if (req.method === "POST" && p === "/api/shutdown") {
    send(req, res, 200, { ok: true, stopping: true });
    setTimeout(shutdown, 150);
    return true;
  }
  if (req.method === "GET" && p === "/api/categories") {
    return send(req, res, 200, { categories: db.prepare("SELECT category, COUNT(*) AS items, MAX(last_scanned) AS last_scanned FROM items GROUP BY category ORDER BY category").all() });
  }
  if (req.method === "GET" && p === "/api/items") {
    const q = (url.searchParams.get("q") || "").trim();
    const category = url.searchParams.get("category");
    const limit = Math.max(1, Math.min(Math.trunc(Number(url.searchParams.get("limit"))) || 200, 20000)), siteCat = url.searchParams.get("site_category");   // the NX reader needs every Cash item (2700+)
    const where = [], args = [];
    if (category) { where.push("category = ?"); args.push(category); }
    if (siteCat) { where.push("site_category = ?"); args.push(siteCat); }
    if (q) { where.push("(name LIKE ? OR CAST(id AS TEXT) = ?)"); args.push(`%${q}%`, q); }
    const order = url.searchParams.get("sort") === "id" ? "id" : "name";
    const rows = db.prepare(`SELECT ${pickCols("items", url.searchParams.get("fields"))} FROM items ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT ${limit}`).all(...args);
    return send(req, res, 200, { items: rows });
  }
  let m = /^\/api\/items\/(\d+)$/.exec(p);
  if (req.method === "GET" && m) {
    const id = Number(m[1]);
    const item = db.prepare(`SELECT ${cols("items")} FROM items WHERE id = ?`).get(id);
    if (!item) return send(req, res, 404, { error: "unknown item" });
    const facts = db.prepare("SELECT key, value, note, source, captured_at FROM item_facts WHERE item_id = ?").all(id);
    const cardRow = db.prepare("SELECT json, permission_status FROM cards WHERE item_id = ?").get(id);
    const scan = db.prepare(`SELECT ${cols("scansView")} FROM scans WHERE item_id = ? ORDER BY captured_at DESC LIMIT 1`).get(id);
    let summary = null;
    if (scan) {
      const ls = db.prepare("SELECT price, slots, max_slots, stats_json FROM listings WHERE scan_id = ? ORDER BY price").all(scan.id);
      summary = { scan_id: scan.id, captured_at: scan.captured_at, window: scan.window_label, listings: ls.length, lowest: ls[0]?.price ?? null, median: median(ls.map((l) => l.price)), clean: ls.filter((l) => l.max_slots && l.slots === l.max_slots).length };
    }
    return send(req, res, 200, { item, facts, card: cardRow ? { ...JSON.parse(cardRow.json), permission_status: cardRow.permission_status } : null, latest_scan: summary });
  }
  if (req.method === "GET" && p === "/api/prices") {
    const ids = (url.searchParams.get("ids") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
    if (!ids.length) return send(req, res, 400, { error: "ids=1,2,3 required" });
    const rows = db.prepare(`SELECT id, name, usual, lowest, last_scanned FROM items WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);
    return send(req, res, 200, { prices: rows });
  }
  if (req.method === "GET" && p === "/api/sources") {
    return send(req, res, 200, { sources: db.prepare(`SELECT ${cols("sources")} FROM sources ORDER BY name`).all() });
  }
  return null;
}
