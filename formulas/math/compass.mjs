// Market: the equations behind inflation, the crate forecast and the plays, with live values from /api/inflation.
const mathLogicHtml = (spec) => spec;   // the server returns the panel as data; the page draws it with mathLogicHtml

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
      { title: "Look-alike forecast (30 days)", items: [
        { name: "Moments", formula: "every item's history is cut every 7 days into moments; each moment notes what the item looked like and its real price change (inflation taken out) over the next 30 days" + (INF?.analogModel ? `      ${INF.analogModel.n ?? INF.analogModel.rows ?? ""} moments in the model now` : "") },
        { name: "What 'looks like' means", formula: `r14, r30 = real growth a day over 2 and 4 weeks      vs = price against its 30-day level      age = log days priced
liq = log units sold a day      burn = worn / (worn + listed)      turn = sold / (sold + listed)
crate = from a crate, rateP = its drop-rate percentile in the crate      lvl = log price against the market median
each feature is divided by its spread (16th to 84th percentile) and weighted: r14 2, r30 1.5, vs 1.2, crate 1.2, liq 1, burn 1, turn 0.8, rateP 0.8, age 0.6, lvl 0.6` },
        { name: "Forecast", formula: `the 30 past moments of OTHER items nearest to this item now (weighted distance)
median of their outcomes = forecast      10th percentile = bad case      90th = extreme case (nothing is capped)
up = share of them that rose      price in 30 days = price now × (1 + median) × (1 + inflation over 30 days)` },
        { name: "Call", formula: `buy  when the gain after the 3% sale tax is over 5% and 60%+ rose
hold when the median is up and 50%+ rose
sell when the median is down and 40% or fewer rose
else hold (look-alikes split)` },
        { name: "Growth a day, hour, minute", formula: "day = (1 + gain30)^(1/30) - 1      hour = (1 + day)^(1/24) - 1      minute = (1 + day)^(1/1440) - 1" },
        { name: "Where it shows", formula: "Market (item table and crate tables), NX Portfolio (Look-alikes, 30 d), Scroll Lab (This item in 30 days), Sin Builder (bargain finder: In 30 days). Code: hub/formulas/analogs.mjs, served by /api/inflation and /api/forecast" },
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
