// The real test of a forecast: write it down today, score it when its day comes. "flat" (today's price) is logged next to it as the bar.
import { dayNum, dayStr } from "../formulas/inflation.mjs";
import { median, mad } from "./stats.mjs";

const has = (db) => db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'forecast_log'").get() != null;
export const HORIZONS = [7, 30];

/** Logs the report's forecasts (buildInflation items with f7 / f30) once a day and scores the ones whose day has passed. */
export function logForecasts(db, report, { now = Date.now(), limit = 5000 } = {}) {
  if (!has(db) || !report?.items) return { logged: 0, scored: 0 };
  const today = dayStr(dayNum(new Date(now).toISOString()));
  const ins = db.prepare("INSERT OR IGNORE INTO forecast_log (item_id, made_day, horizon, model, price, q10, q50, q90) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  let logged = 0;
  for (const o of report.items.slice(0, limit)) {
    if (!(o.price > 0) || !Number.isInteger(o.id)) continue;
    const price = Math.round(o.price);
    for (const h of HORIZONS) {
      const f = h === 7 ? o.f7 : o.f30;
      if (!(f > 0)) continue;
      logged += Number(ins.run(o.id, today, h, o.analog ? "analogs" : "trend", price, h === 30 && o.f30lo > 0 ? Math.round(o.f30lo) : null, Math.round(f), h === 30 && o.f30hi > 0 ? Math.round(o.f30hi) : null).changes);
      ins.run(o.id, today, h, "flat", price, null, price, null);
    }
  }
  return { logged, scored: scoreForecasts(db, { now }) };
}

/** Fills `actual` with the median price (sales, else daily values) of the days around made_day + horizon. */
export function scoreForecasts(db, { now = Date.now() } = {}) {
  const today = dayNum(new Date(now).toISOString());
  const due = db.prepare("SELECT item_id, made_day, horizon, model FROM forecast_log WHERE scored_at IS NULL AND date(made_day, '+' || (horizon + 1) || ' days') < ? LIMIT 20000").all(dayStr(today));
  const sales = db.prepare("SELECT price FROM sales WHERE item_id = ? AND sold_at >= ? AND sold_at < ?");
  const daily = db.prepare("SELECT median AS price FROM daily_prices WHERE item_id = ? AND day >= ? AND day < ? AND median > 0");
  const set = db.prepare("UPDATE forecast_log SET actual = ?, scored_at = ? WHERE item_id = ? AND made_day = ? AND horizon = ? AND model = ?");
  let n = 0;
  for (const r of due) {
    const d = dayNum(r.made_day) + r.horizon, from = dayStr(d - 1), to = dayStr(d + 2);
    let v = sales.all(r.item_id, from, to).map((x) => x.price);
    if (!v.length) v = daily.all(r.item_id, from, to).map((x) => x.price);
    set.run(v.length ? Math.round(median(v)) : null, new Date(now).toISOString(), r.item_id, r.made_day, r.horizon, r.model);
    if (v.length) n++;
  }
  return n;
}

/** Scores so far per model and horizon: count, mean and median absolute log error, share of actuals inside q10..q90. */
export function forecastScores(db) {
  if (!has(db)) return [];
  const rows = db.prepare("SELECT horizon, model, q10, q50, q90, actual FROM forecast_log WHERE actual IS NOT NULL").all(), by = new Map();
  for (const r of rows) (by.get(r.horizon + "|" + r.model) || by.set(r.horizon + "|" + r.model, []).get(r.horizon + "|" + r.model)).push(r);
  return [...by.values()].map((l) => {
    const e = l.map((r) => Math.abs(Math.log(r.actual / r.q50))), banded = l.filter((r) => r.q10 != null && r.q90 != null);
    return { horizon: l[0].horizon, model: l[0].model, n: l.length, mae: e.reduce((t, v) => t + v, 0) / e.length, mdae: median(e), spread: mad(e), coverage: banded.length ? banded.filter((r) => r.actual >= r.q10 && r.actual <= r.q90).length / banded.length : null };
  }).sort((a, b) => a.horizon - b.horizon || (a.model < b.model ? -1 : 1));
}
