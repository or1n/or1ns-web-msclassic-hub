// Cash Shop item insights: one row per Cash Shop item with everything the hub knows, and a prediction made for that item alone.
//
// Sources: cash-portfolio-market/catalog.json (crates, drop rates, NX prices), cash-portfolio-market/history.json (daily typical price,
// sales and volume from meso.watch and cozy.markets), the hub database (cozy.markets totals ever listed and ever sold, the sales it saw)
// and ClassicRank (how many characters wear it: a worn copy can never be traded again).
//
// The numbers:
//   sold_total     the highest "times sold" any source reports (meso.watch and cozy.markets see mostly the same shops; the bigger set wins)
//   volume         mesos that changed hands: the sum of the sales the hub saw one by one when that is the biggest, else sold_total x median sold price
//   worn           characters seen wearing it, all time (ClassicRank); worn_7d the last 7 days
//   burn           worn / (worn + listed ever): the share of the copies seen that are locked on a character
//   listed_now     listings the newest item read found; listed_total every listing cozy.markets has seen
//   growth_d       price growth per day: slope of log(price) over the days the hub has (least squares), so +1% means about +1% a day
//   nx_rate        mesos per NX: typical price / NX price, for items bought with NX directly
//   predict_30d    price in 30 days: the item's own growth pulled half way to the Cash Shop average (one item's few days are noisy),
//                  plus a demand push when it is being worn faster than it is listed, minus a push when supply keeps rising unworn
//   score 0..100   how good it looks to hold or buy against the average Cash Shop item; action: buy / hold / sell
import { notSuspectSql } from "./price-check.mjs";
import { TAX } from "./stats.mjs";
import { median } from "./stats.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wornByGameId } from "./classicrank.mjs";

const key = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const read = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };

/** Least-squares slope of log(price) per day over [{day, price}] (needs 3 days); null otherwise. */
export function growthPerDay(points) {
  const pts = points.filter((p) => p.price > 0);
  if (pts.length < 3) return null;
  const t0 = Date.parse(pts[0].day);
  const xs = pts.map((p) => (Date.parse(p.day) - t0) / 864e5), ys = pts.map((p) => Math.log(p.price));
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let num = 0, den = 0; for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den > 0 ? num / den : null;
}

export function cashInsights({ db, DATA, holdings = [], forecast = null }) {
  const cat = read(join(DATA, "cash-portfolio-market", "catalog.json"), { crates: [], items: [] });
  const snaps = read(join(DATA, "cash-portfolio-market", "history.json"), { snapshots: [] }).snapshots || [];
  const worn = db ? wornByGameId(db) : new Map();

  // one price per item per day (the last snapshot of the day; meso.watch and cozy are merged, cozy wins a tie as it scans more often)
  const daily = new Map(), latest = new Map();
  for (const s of snaps) {
    const day = s.taken_at.slice(0, 10);
    for (const it of s.items || []) {
      const k = key(it.name); if (!it.typical) continue;
      const m = daily.get(k) || new Map(); m.set(day, it.typical); daily.set(k, m);
      const l = latest.get(k) || {};
      latest.set(k, { ...l, typical: it.typical, trend_7d: it.trend_7d ?? l.trend_7d ?? null, [s.source === "meso.watch" ? "mw" : "cz"]: { sales: it.sales ?? null, volume: it.volume ?? null, listed: it.listed ?? it.count ?? null } , at: s.taken_at });
    }
  }

  // the hub database: cozy totals and the single sales it saw, by game id
  const dbRows = new Map();
  if (db) {
    const q = db.prepare(`SELECT i.id, i.name, i.game_id, i.listings, i.usual,
        (SELECT listed FROM market_snapshots m WHERE m.item_id = i.id ORDER BY captured_at DESC LIMIT 1) AS listed_snap,
        (SELECT sold FROM market_snapshots m WHERE m.item_id = i.id ORDER BY captured_at DESC LIMIT 1) AS ever_sold,
        (SELECT sold_median FROM market_snapshots m WHERE m.item_id = i.id ORDER BY captured_at DESC LIMIT 1) AS sold_median,
        (SELECT COUNT(*) FROM sales s WHERE s.item_id = i.id) AS sales_seen,
        (SELECT SUM(price * COALESCE(qty, 1)) FROM sales s WHERE s.item_id = i.id AND ${notSuspectSql(db, "s")}) AS sales_value,
        (SELECT MAX(sold_at) FROM sales s WHERE s.item_id = i.id) AS last_sold,
        (SELECT listed FROM price_points pp WHERE pp.item_id = i.id AND pp.source = 'cozy.markets' AND pp.listed IS NOT NULL ORDER BY captured_at DESC LIMIT 1) AS listed_cozy
      FROM items i WHERE i.category = 'Cash' OR i.site_category = 'Cash'`);
    for (const r of q.all()) dbRows.set(key(r.name), r);
  }

  const crateOf = new Map(); for (const c of cat.crates || []) for (const it of c.items || []) { const k = key(it.name); if (!crateOf.has(k)) crateOf.set(k, []); crateOf.get(k).push({ crate: c.id, rate: it.rate ?? null }); }
  const held = new Map(); for (const h of holdings) { const k = key(h.name); const o = held.get(k) || { qty: 0, cost: 0 }; o.qty += h.qty || 1; o.cost += (h.buy_price || 0) * (h.qty || 1); held.set(k, o); }

  const rows = [];
  for (const it of cat.items || []) {
    const k = key(it.name), l = latest.get(k) || {}, d = dbRows.get(k) || {}, gid = Number(it.code) || d.game_id || null;
    const w = (gid && worn.get(gid)) || null;
    const series = [...(daily.get(k) || new Map())].sort().map(([day, price]) => ({ day, price }));
    const price = l.typical ?? d.usual ?? null;
    const sold = [l.mw?.sales, l.cz?.sales, d.ever_sold].filter(Number.isFinite);
    const sold_total = sold.length ? Math.max(...sold) : null;
    const vols = [l.mw?.volume, l.cz?.volume, d.sales_value, sold_total && (d.sold_median || price) ? sold_total * (d.sold_median || price) : null].filter(Number.isFinite);
    // two different counts: every listing ever seen (the list page), and what the newest item read found listed
    const listed_total = d.listed_cozy ?? d.listings ?? l.cz?.listed ?? null, listed_now = d.listed_snap ?? null;
    rows.push({
      name: it.name, game_id: gid, cozy_id: d.id ?? null, icon: it.icon, nx_price: it.nx_price ?? null, crates: crateOf.get(k) || [],
      price, trend_7d: l.trend_7d ?? null, series,
      listed_now, listed_total, sold_total, sold_sources: { meso_watch: l.mw?.sales ?? null, cozy: d.ever_sold ?? l.cz?.sales ?? null }, sales_seen: d.sales_seen || 0, last_sold: d.last_sold ?? null,
      volume: vols.length ? Math.max(...vols) : null,
      worn: w?.all ?? null, worn_30d: w?.d30 ?? null, worn_7d: w?.d7 ?? null, worn_1d: w?.d1 ?? null, worn_rank: w?.rank ?? null, female_pct: w?.female_pct ?? null, slot: w?.slot ?? null,
      growth_d: growthPerDay(series), nx_rate: it.nx_price && price ? price / it.nx_price : null,
      held: held.get(k) || null,
    });
  }

  // the Cash Shop average to compare against, and the NX rate
  const avgGrowth = median(rows.filter((r) => r.crates.length).map((r) => r.growth_d)) ?? 0;
  const nxRates = rows.filter((r) => r.nx_rate && r.sold_total >= 5).map((r) => r.nx_rate);
  const nxRate = median(nxRates);
  for (const r of rows) {
    const g = r.growth_d ?? avgGrowth;
    const shrunk = 0.5 * g + 0.5 * avgGrowth;
    r.burn = r.worn != null && r.listed_total != null ? r.worn / Math.max(1, r.worn + r.listed_total) : null;
    // demand: worn in the last 7 days against what is listed now (> 1: it is worn away faster than people list it)
    r.demand = r.worn_7d != null && r.listed_now != null ? r.worn_7d / Math.max(1, r.listed_now) : null;
    const push = r.demand == null ? 0 : Math.max(-0.004, Math.min(0.006, Math.log2(1 + r.demand) * 0.003 - 0.002));
    r.growth_pred = shrunk + push;
    // a trend fades: growth is capped at +-1% a day and counted with a 14-day half-life, so 30 days weigh as about 12
    const gp = Math.max(-0.01, Math.min(0.01, r.growth_pred)), eff = 14 * (1 - Math.exp(-30 / 14));
    r.predict_30d = r.price ? Math.round(r.price * Math.exp(gp * eff)) : null;
    r.predict_pct = r.price ? Math.round((Math.exp(gp * eff) - 1) * 1000) / 10 : null;
    const rel = (r.growth_pred - avgGrowth) * 100;   // % a day better than the average item
    const liq = r.sold_total ? Math.min(1, Math.log10(1 + r.sold_total) / 3) : 0;
    r.score = Math.round(Math.max(0, Math.min(100, 50 + rel * 15 + (r.burn ?? 0.5) * 20 - 10 + (liq - 0.5) * 10)));
    r.action = r.score >= 62 ? "buy" : r.score >= 42 ? "hold" : "sell";
    // One forecast for every app: when the hub's market build is given (look-alike forecast, the same as the Market page and
    // /api/forecast), its 30-day price and call replace this file's simpler trend guess, so NX Portfolio and Market never disagree.
    const f = forecast?.get(key(r.name));
    if (f) r.look = f;
    if (f && f.call && f.f30 && r.price) { r.trend_predict_pct = r.predict_pct; r.predict_30d = Math.round(f.f30); r.predict_pct = Math.round((f.f30 / r.price - 1) * 1000) / 10; r.action = f.call; r.action_why = f.why || null; r.forecast_source = "look-alikes"; }
    else r.forecast_source = "trend";
    if (r.nx_rate && nxRate) r.nx_deal = r.nx_rate < nxRate * 0.85 ? "cheap in mesos" : r.nx_rate > nxRate * 1.15 ? "dear in mesos" : "fair";
  }

  // crates: what one crate is worth in mesos on average (rate x price), against what its NX costs at the NX rate
  const byName = new Map(rows.map((r) => [key(r.name), r]));
  const crates = (cat.crates || []).map((c) => {
    let ev = 0, covered = 0;
    for (const it of c.items || []) { const r = byName.get(key(it.name)); if (r?.price && it.rate) { ev += it.rate / 100 * r.price * (1 - TAX); covered += it.rate; } }
    const cost = c.price_unit === "NX" && c.price_nx && nxRate ? c.price_nx * nxRate : null;
    return { id: c.id, name: c.name, label: c.label ?? null, window: c.window, price_nx: c.price_nx, ev_meso: Math.round(ev), rates_covered_pct: Math.round(covered * 10) / 10, cost_meso: cost && Math.round(cost), ev_ratio: cost ? Math.round(ev / cost * 100) / 100 : null };
  });

  // NX rate per day (median of the NX items' price / NX price)
  const nxHistory = [];
  for (const s of snaps) { const day = s.taken_at.slice(0, 10); const v = median((s.items || []).map((x) => { const r = byName.get(key(x.name)); return r?.nx_price && x.typical ? x.typical / r.nx_price : null; })); if (v) nxHistory.push({ day, at: s.taken_at, rate: Math.round(v * 10) / 10 }); }

  for (const r of rows) r.series = r.series.slice(-60);
  return { at: new Date().toISOString(), avg_growth_d: avgGrowth, nx_rate: nxRate, nx_history: nxHistory, crates, items: rows };
}
