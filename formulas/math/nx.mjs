// NX Portfolio: the equations behind every number, with the live inflation figures from the hub.
import { mathLogicHtml } from "/shared/js/math-logic.mjs";

export async function nxMath() {
  let inf = null;
  try { const r = await fetch("http://127.0.0.1:8770/api/inflation", { cache: "no-store" }); if (r.ok) inf = await r.json(); } catch { /* hub off */ }
  const b = inf?.best, t = inf?.forecast?.timing?.all;
  const pc = (v, d = 1) => (v == null ? "n/a" : (v * 100).toFixed(d) + "%");
  return mathLogicHtml({
    intro: "Prices come from your imports (meso.watch, cozy.markets) and from the hub's meowdb history. Every figure on the Inventory, Crates, Ranking and History pages is one of the equations below.",
    sections: [
      { title: "Your portfolio", open: true, items: [
        { name: "Worth and cost", formula: "value = sum( qty * typical price )      cost = sum( qty * buy price )\nP/L = value - cost         P/L % = P/L / cost" },
        { name: "In real money", formula: "rate(t) = meso per 1 unit of money, from the import nearest in time (per 1K meso)\nvalue in money = value / rate(now)       cost in money = cost / rate(bought)", note: "Meso price changes make a gain in meso different from a gain in money." },
        { name: "Meso inflation against money", formula: "inflation = rate(now) / rate(bought) - 1      > 0 means a unit of money buys more meso now: meso lost value" },
        { name: "Sale tax", formula: "you keep price * (1 - 0.03) when you sell on the Free Market" },
      ] },
      { title: "Crates", items: [
        { name: "Expected value of one crate", formula: "EV = sum( rate(i) * typical price(i) )  over items with a known rate and price\ncoverage = sum( rate(i) )      per NX = EV / crate price in NX", note: "Rates come from Nexon's rate posts (or meso.watch where the post is gone). Coverage under 100% means some items are not priced yet." },
        { name: "Chance of at least X meso", formula: "P(item >= X) = sum( rate(i) ) over items with price >= X" },
        { name: "Sale window and grace", formula: "crate sells T0 .. Tend; crates bought on the last day can be opened for 7 more days (Tend + 7)\nprogress p = (day - T0) / (Tend - T0)", note: "See the Market Compass for the price curve by progress and the forecast of the best day to buy and sell." },
      ] },
      { title: "Inflation line on the chart", items: [
        { name: "Paid, if it had only kept up with inflation", formula: "line(t) = cost(t) * Index(t) / Index(t0)\nIndex = chain of daily median log-returns of a basket with steady supply (hub /api/inflation)", live: b ? [["drift", pc(b.perDay, 2) + " a day"], ["month", pc(b.perMonth, 0)], ["basis", b.basket], ["confidence", b.confidence]] : [["hub", "not reachable"]] },
        { name: "Does an item beat inflation?", formula: "real(t) = P(t) / ( Index(t) / Index(t0) )      net = 0.97 * real(end) / real(start) - 1\nhold if net > 5% and the item stood above its start on at least 60% of days", live: t ? [["cheapest at", pc(t.buy.p, 0) + " of the sale"], ["price then", pc(t.buy.ratio, 0) + " of opening"]] : [] },
      ] },
    ] });
}
