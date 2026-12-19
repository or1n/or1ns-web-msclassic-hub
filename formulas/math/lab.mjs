// Scroll Lab: the equations and decision rules behind routes, merching and the Hot tab.
const mathLogicHtml = (spec) => spec;   // the server returns the panel as data; the page draws it with mathLogicHtml

export function labMath(cal) {
  const p = cal?.priors?._all, ps = cal?.priors?.Scrolls;
  const pct = (v) => (v == null ? "n/a" : (v * 100).toFixed(0) + "%");
  return mathLogicHtml({
    intro: "Classic World scrolls only: Lesser 100% (+1), Intermediate 60% (+2), Greater 10% (+4), Chaos 10% (+5, destroys the item on half of its failures). A failed scroll always uses one slot. Everything is priced from real listings and sales; the code lives in the hub: hub/formulas/scroll/engine.mjs, hot.mjs, risk.mjs and hub/formulas/market-model.mjs; the lab only draws it.",
    sections: [
      { title: "Value of an item state", open: true, items: [
        { name: "Dynamic programme over (slots s, gain g)", formula: "V(s, g) = max( sell, max over scrolls k of  -price(k) + p(k) * V(s-1, g+gain(k)) + (1-p(k)) * (1-d(k)) * V(s-1, g) )\nsell = market price of the state (s, g) after fee and sale share      d(k) = destroy chance on failure (Chaos 0.5)\nV = sell price when no slots are left", note: "Exact: every state is solved once, so the plan is the best average, not a heuristic." },
        { name: "Pass / fail plan", formula: "action(s, g) = sell | scroll with k*      after a failure the plan is re-read at (s-1, g): sell it lighter, finish it with 100% scrolls, or stop", note: "This is the salvage logic: a bricked item is sold as it is, padded with cheap 100% or 60% scrolls, or sold to an NPC, whichever the market pays most for." },
        { name: "Risk tolerance", formula: "try the 10% scroll first when V(gamble) >= (1 - riskTol) * V(best)", note: "A failed 10% scroll costs one slot, not the item, so it is often nearly free to try." },
      ] },
      { title: "Prices and the 3% tax", items: [
        { name: "Resale of a state", formula: "sell(s, g) = quantile q of the asks in that state * (1 - 0.03) * share\nstate with too few listings: the nearest states, then NPC price, never more than it cost you", live: [["sold vs asked, scrolls", pct(ps)], ["sold vs asked, all items", pct(p)]] },
        { name: "Sale share", formula: "share = median( sold price / ask of the same item ) from the hub's sales      scrolls are the same every time, so their share is exact; gear is a stress case", note: "Setting 'Resale value basis' switches between realistic sales and asked prices." },
        { name: "Buying many", formula: "cost of n scrolls = sum of the n cheapest asks (the book is walked up), not n * the cheapest" },
        { name: "Strict market", formula: "a failed state is resold only where the market lists that exact state; otherwise the value is capped by what it cost you" },
      ] },
      { title: "Hot ways (steady and outliers)", items: [
        { name: "Profit of one listing", formula: "profit = V(s, g) - price      ROI = profit / ( price + scrolls spent )", note: "Evaluated on three price lists: all listings, last 6 hours, last 24 hours, plus a stress list (sales pay less than asks)." },
        { name: "Trust (robust) value", formula: "robust = min( profit on the lists that have data, stress profit )      steady needs robust > 0 and a high chance the plan wins" },
        { name: "Chance it is still there", formula: "P(there) = survival(age, price vs median)^(minutes to get there)      older listings last longer, bargains go faster (fitted from repeated scans)" },
        { name: "Time to sell", formula: "days ~ units in the book / sales per day      profit per day tied up = ROI / days" },
        { name: "Tiers (if / else)", formula: "sure: wins on every outcome      steady: expected profit > 0 with chance of profit >= minP and ROI >= minRoi\noutlier: listing of the last hour priced far under its median      else: skip" },
        { name: "Sizing", formula: "stake = Kelly-style fraction of capital, shrunk by lambda, capped by what the book holds", note: "Risk lives in lib/risk.mjs." },
      ] },
      { title: "Where each rule is tested", items: [
        { name: "Tests", formula: "tests/risk.test.mjs, tests/hot.test.mjs, hub/formulas/market-model.test.mjs: each tier and each branch above has a case." },
      ] },
    ] });
}
