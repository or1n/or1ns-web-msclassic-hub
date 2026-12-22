// Chart series the extension read from the chart on a cozy.markets item page (the chart library's own data object, never a picture).
// Hostile data: types, ranges and lengths are checked, unknown keys are dropped, an unknown item is counted and never guessed.
// A series is stored once per item, chart and name; the same points again are kept as they are (content hash), changed points replace it.
import { createHash } from "node:crypto";
import { knownItemId } from "./db.mjs";

export const MAX_CHARTS = 12, MAX_SERIES = 12, MAX_POINTS = 1500, CHART_LIBS = ["chartjs", "highcharts", "echarts", "apexcharts", "plotly", "svg"];
const MAX_ABS = 1e15;
const text = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) || null : null);
const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
const fin = (v) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_ABS ? v : null);

/** One point: [x, y] with x a finite number or a short label, y a finite number or null (a gap). Anything else is null. */
export function cleanPoint(p) {
  if (!Array.isArray(p) || p.length !== 2) return null;
  const x = typeof p[0] === "string" ? text(p[0], 40) : fin(p[0]);
  if (x == null) return null;
  const y = p[1] == null ? null : fin(p[1]);
  return p[1] != null && y == null ? null : [x, y];
}

/** The charts of one item page. Replaces a stored series only when its points changed. */
export function fileCharts(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, kept: 0, rejected: 0, unmatched: false };
  const id = Number.isSafeInteger(body?.item) && body.item > 0 ? knownItemId(db, body.item) : null;
  if (id == null) { out.unmatched = true; return out; }
  const at = new Date(now).toISOString();
  const get = db.prepare("SELECT hash FROM item_chart_series WHERE item_id = ? AND chart_key = ? AND series = ?");
  const put = db.prepare(`INSERT INTO item_chart_series (item_id, chart_key, lib, title, series, n, points_json, hash, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_id, chart_key, series) DO UPDATE SET lib = excluded.lib, title = excluded.title, n = excluded.n, points_json = excluded.points_json, hash = excluded.hash, captured_at = excluded.captured_at`);
  db.exec("BEGIN IMMEDIATE");
  try {
    let ci = 0;
    for (const c of Array.isArray(body?.charts) ? body.charts.slice(0, MAX_CHARTS) : []) {
      ci++;
      const lib = CHART_LIBS.includes(c?.lib) ? c.lib : null, title = text(c?.title, 120);
      if (!lib || !Array.isArray(c.series)) { out.rejected++; continue; }
      const key = `${lib}:${slug(title) || ci}`;
      for (const s of c.series.slice(0, MAX_SERIES)) {
        const name = text(s?.name, 80) || "series", pts = [];
        for (const p of Array.isArray(s?.points) ? s.points.slice(0, MAX_POINTS) : []) { const q = cleanPoint(p); if (q) pts.push(q); }
        if (pts.length < 2) { out.rejected++; continue; }
        const json = JSON.stringify(pts), hash = createHash("sha256").update(json).digest("hex");
        if (get.get(id, key, name)?.hash === hash) { out.kept++; continue; }
        put.run(id, key, lib, title, name, pts.length, json, hash, at); out.filed++;
      }
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/** The stored charts of one item (declared fields only), grouped by chart. */
export function itemCharts(db, itemId) {
  const rows = db.prepare("SELECT chart_key, lib, title, series, n, points_json, captured_at FROM item_chart_series WHERE item_id = ? ORDER BY chart_key, series LIMIT ?").all(itemId, MAX_CHARTS * MAX_SERIES);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.chart_key)) by.set(r.chart_key, { key: r.chart_key, lib: r.lib, title: r.title, captured_at: r.captured_at, series: [] });
    by.get(r.chart_key).series.push({ name: r.series, n: r.n, points: JSON.parse(r.points_json) });
  }
  return [...by.values()];
}

/** Items the chart job should read next: no chart stored in the last `maxAgeDays` days, hub ids below 5,000,000 (the site's own ids), lowest id first. */
export function chartPlan(db, limit = 50, maxAgeDays = 7, now = Date.now()) {
  const since = new Date(now - maxAgeDays * 86400e3).toISOString();
  return db.prepare("SELECT id FROM items WHERE id < 5000000 AND id NOT IN (SELECT item_id FROM item_chart_series WHERE captured_at > ?) ORDER BY id LIMIT ?")
    .all(since, Math.max(1, Math.min(200, Math.floor(limit) || 50))).map((r) => r.id);
}
