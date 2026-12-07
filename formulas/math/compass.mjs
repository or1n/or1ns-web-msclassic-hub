// Market Compass: the equations behind inflation, the crate forecast and the plays, with live values from /api/inflation.
import { mathLogicHtml } from "/shared/js/math-logic.mjs";

export function compassMath(INF) {
  const pc = (v, d = 1) => (v == null ? "n/a" : (v * 100).toFixed(d) + "%");
  const b = INF?.best, F = INF?.forecast, t = F?.timing?.all;
  return mathLogicHtml({
    intro: "Every number comes from the hub's merged price series: one series per item (latest days from cozy.markets and meso.watch, then the item's own sales, then meowdb for the long history; the same day is never counted twice). The code is hub/formulas/inflation.mjs and hub/lib/market-inflation.mjs.",
    sections: [
      { title: "Inflation", open: true, items: [
        { name: "Daily return of one item", formula: "r(i,t) = ln( P(i,t) / P(i,t-1) )      only for two consecutive days; |r| > 1.2 is dropped as a data error" },
        { name: "Basket return and index", formula: "R(t) = trimmed mean of r(i,t) over the items that have both days (20% cut per tail, at least 5 items)\nIndex(t) = exp( sum of R up to t )      drift per day = exp( (mean(R) + median(R)) / 2 ) - 1", live: b ? [["base inflation", pc(b.perDay, 2) + " a day"], ["month", pc(b.perMonth, 0)], ["items", b.items], ["days", b.daysUsed], ["confidence", b.confidence]] : [] },
        { name: "Whole market (index)", formula: "total = every item with 6+ prices      base = items outside crates (steady supply) = the headline and the deflator\nscrolls = scroll prices      crates = crate items      crates after sale = crate items 7+ days after their sale ended", note: "Crate items run hotter than the base because their supply stops when a crate ends; the base is the fair measure of how fast mesos lose value." },
      ] },
      { title: "Crate lifecycle and forecast", items: [
        { name: "Progress and grace window", formula: "p = ( day - T0 ) / ( Tend - T0 )      grace window = Tend .. Tend + 7 days (crates bought on the last day can still be opened)" },
        { name: "Price curve", formula: "ratio(i,p) = real price at p / the item's own real price in its first 2 days\ncurve(p) = median over crates of ( median over that crate's items )      each crate counts once per step, 2+ crates needed", note: "Every finished crate of 30 days or less teaches the curve, the Founder's crate included." },
        { name: "Best day to buy and sell", formula: "buy p* = argmin curve(p) while on sale or in the grace window; sell p+ = argmax after p* where 3+ crates agree\nbuy date = T0 + p* * length: a date in the future when p now < p*, in the past when it has gone by\nexpected low = price now * curve(p*) / curve(p now)      edge = curve(p+) * 0.97 / curve(p*) - 1", live: t ? [["buy at", pc(t.buy.p, 0) + " of the sale"], ["price then", pc(t.buy.ratio, 0) + " of opening"], ["learned from", F.learnedFrom.length + " crates"]] : [] },
      ] },
      { title: "What to do with an item now", items: [
        { name: "Recent real growth", formula: "real(t) = P(t) / ( Index(t) / Index(t0) )      growth = Theil-Sen slope of ln(real) over the last 14 days, per day\n(the median of all pairwise slopes, so a few odd sales cannot decide it; needs 5+ prices over 6+ days)", note: "Since-launch returns are shown but never decide the call: an old item already far up has little left per day." },
        { name: "The call (if / else)", formula: "falling: growth <= -1% a day\nmature: older than 45 days, up 300%+ since its first price, and growth < 1% a day\nrising: growth >= 1% a day and sells 2+ a day\nvalue: priced 15%+ under its own 30-day level and sells\nsteady: |growth| < 1% a day\nelse thin (too little data or too few sales)" },
        { name: "Score", formula: "score = growth * min( 1, sold per day / 10 + 0.3 )      the table is sorted by it" },
      ] },
      { title: "Market friction", items: [
        { name: "Sale tax", formula: "you keep price * 0.97 when you sell on the Free Market: every edge above is after that tax" },
      ] },
    ] });
}
