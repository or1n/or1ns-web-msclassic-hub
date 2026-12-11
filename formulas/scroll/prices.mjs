// The price to plan a scroll with: the newest real market data, never an older number when a newer one exists. Pure.
//  1. asks of a scan at most `freshH` hours old: the cheap end (20th percentile, so one bait listing does not set it): what you pay now
//  2. sales of the last `soldH` hours (the extension saves each sale with its time): their median, when at least `minSold` sold and the
//     newest sale is newer than the scan; a scroll nobody lists right now but that sold yesterday is still priced
//  3. asks of a scan at most a day old
//  4. the site's list-page snapshot of at most `snapH` hours (its cheap end, p25 of everything listed), when a listing scan saw nothing
//     but the list page counted listings: that is a failed capture, flagged `gap`, and a fresh scan is asked for
//  5. the cozy.markets usual price (flagged with its age), else nothing
import { quantile } from "./engine.mjs";

const hoursAgo = (t, now) => (t ? (now - Date.parse(t)) / 36e5 : Infinity);

export function pickScrollPrice({ asks = [], scanAt = null, sales = [], usual = null, usualAt = null, snap = null }, { now = Date.now(), freshH = 6, soldH = 72, minSold = 3, snapH = 168 } = {}) {
  const ap = asks.map((a) => a.price).filter((p) => p > 0);
  const scanH = hoursAgo(scanAt, now);
  const fromAsks = (state) => ({ state, price: ap.length >= 3 ? Math.round(quantile(ap, 0.2)) : Math.min(...ap), min: Math.min(...ap), n: ap.length, at: scanAt, ageH: scanH });
  if (ap.length && scanH <= freshH) return { ...fromAsks("listed"), source: "asks" };
  const recent = sales.filter((s) => s.price > 0 && hoursAgo(s.sold_at, now) <= soldH);
  const newestSale = recent.map((s) => s.sold_at).sort().pop() ?? null;
  if (recent.length >= minSold && hoursAgo(newestSale, now) < scanH) return { state: "sold", source: "sales", price: Math.round(quantile(recent.map((s) => s.price), 0.5)), min: Math.min(...recent.map((s) => s.price)), n: recent.length, at: newestSale, ageH: hoursAgo(newestSale, now) };
  if (ap.length && scanH <= 24) return { ...fromAsks("listed"), source: "asks" };
  const snapH0 = hoursAgo(snap?.captured_at, now);
  const gap = !!(snap && snap.listed > 0 && !ap.length && scanAt && Math.abs(snapH0 - scanH) < 24 * 7);   // the list page counted listings the scan did not save
  if (scanAt && scanH <= 24 && !(gap && snapH0 <= scanH)) return { state: "none", source: "asks", price: null, n: 0, at: scanAt, ageH: scanH };
  if (snap && snap.listed > 0 && (snap.p25 ?? snap.low) > 0 && snapH0 <= snapH) return { state: "old", source: "snapshot", price: Math.round(snap.p25 ?? snap.low), min: snap.low ?? null, median: snap.median ?? null, n: snap.listed, at: snap.captured_at, ageH: snapH0, gap };
  if (usual != null) return { state: scanAt ? "old" : "unscanned", source: "usual", price: usual, n: 0, at: usualAt, ageH: hoursAgo(usualAt, now) };
  return { state: scanAt ? "old" : "unscanned", source: null, price: null, n: 0, at: null, ageH: null };
}
