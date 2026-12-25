// Fits the market model (formulas/market-model.mjs) from the hub's own data: what sales paid against what was asked, how fast each item
// sells, and how long listings last. Reads only; the numbers are served at /api/market-calibration and cached for ten minutes.
import { notSuspectSql } from "./price-check.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";
import { oneOf } from "./sql-ident.mjs";
import { calibrate, categoryPriors, fitSurvival, DEFAULT_SURVIVAL, quantile } from "../formulas/market-model.mjs";

const key = (l) => `${l.price}|${l.listed_at}|${l.channel}|${l.room}|${l.shop}`;

export function fitCalibration(db, { minSales = 30, maxGapH = 3.5, minGapH = 0.5 } = {}) {
  const q = (s, ...a) => db.prepare(s).all(...a);
  const flagged = q("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listing_flags'").length ? notFlaggedSql("l") : "1 = 1";   // sold, gone or hidden asks do not count (a bare test database has no flag table)
  const items = q("SELECT s.item_id AS id, i.name, i.category, COUNT(*) AS n FROM sales s JOIN items i ON i.id = s.item_id GROUP BY s.item_id");
  const cals = [];
  for (const it of items) {
    if (it.n < 5) continue;
    const sales = q(`SELECT price, qty, sold_at FROM sales WHERE item_id = ? AND ${notSuspectSql(db, "sales")}`, it.id);
    const scan = q("SELECT id, captured_at FROM scans WHERE item_id = ? AND source = 'cozy.markets' ORDER BY captured_at DESC LIMIT 1", it.id)[0];
    const asks = scan ? q(`SELECT l.price, l.stock FROM listings l WHERE l.scan_id = ? AND l.price > 0 AND ${oneOf(flagged, ["1 = 1", notFlaggedSql("l")])}`, scan.id).flatMap((l) => Array(Math.max(1, l.stock || 1)).fill(l.price)) : [];
    const c = calibrate({ soldPrices: sales.map((s) => s.price), soldTimes: sales.map((s) => s.sold_at), askPrices: asks }, { prior: 0.76, priorWeight: 50 });
    cals.push({ id: it.id, name: it.name, category: it.category, scanAt: scan?.captured_at ?? null, ...c });
  }
  const priors = categoryPriors(cals);
  // second pass: pull each item's factor toward its CATEGORY's, not toward one global number
  const out = {};
  for (const c of cals) {
    const prior = priors[c.category] ?? priors._all;
    const factor = c.raw == null ? prior : (c.n * c.raw + 50 * prior) / (c.n + 50);
    out[c.id] = { name: c.name, category: c.category, sales: c.n, perDay: c.perDay, medSold: c.medSold, medAsk: c.medAsk, raw: c.raw, factor: Math.min(1.25, Math.max(0.1, factor)), clearDays: c.clearDays, p25Sold: c.p25Sold, p75Sold: c.p75Sold, scanAt: c.scanAt };
  }
  // survival: pairs of scans of one item between minGapH and maxGapH apart
  const rows = [];
  const ids = q("SELECT item_id AS id FROM scans WHERE source = 'cozy.markets' GROUP BY item_id HAVING COUNT(*) >= 2").map((r) => r.id);
  for (const id of ids) {
    const scans = q("SELECT id, captured_at, window_seconds FROM scans WHERE item_id = ? AND source = 'cozy.markets' ORDER BY captured_at", id);
    for (let i = 0; i < scans.length - 1; i++) {
      const A = scans[i], B = scans[i + 1];
      const gapH = (Date.parse(B.captured_at) - Date.parse(A.captured_at)) / 36e5;
      if (gapH < minGapH || gapH > maxGapH) continue;
      const La = q("SELECT price, listed_at, channel, room, shop FROM listings WHERE scan_id = ? AND price > 0 AND listed_at IS NOT NULL", A.id);
      const Lb = q("SELECT price, listed_at, channel, room, shop FROM listings WHERE scan_id = ? AND price > 0 AND listed_at IS NOT NULL", B.id);
      if (La.length < 20 || Lb.length < 5) continue;
      const inB = new Set(Lb.map(key)), winB = (B.window_seconds || 86400) * 1000;
      const seen = La.filter((l) => Date.parse(B.captured_at) - Date.parse(l.listed_at) <= winB);   // listings B's window can see
      if (seen.length < 20) continue;
      const med = quantile(seen.map((l) => l.price), 0.5);
      for (const l of seen) rows.push({ ageH: (Date.parse(A.captured_at) - Date.parse(l.listed_at)) / 36e5, ratio: l.price / med, gone: inB.has(key(l)) ? 0 : 1, gapH });
    }
  }
  const survival = rows.length >= 500 ? fitSurvival(rows) : { ...DEFAULT_SURVIVAL, n: rows.length, fallback: true };
  return { updated_at: new Date().toISOString(), priors, items: out, survival, note: "factor = what a typical sale pays as a share of the typical ask; survival = share of listings gone about 2 hours later by age and price." };
}
