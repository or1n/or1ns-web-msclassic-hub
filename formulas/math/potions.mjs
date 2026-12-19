// Potion Market: the equations behind the ranking.
const mathLogicHtml = (spec) => spec;   // the server returns the panel as data; the page draws it with mathLogicHtml

export function potionsMath() {
  return mathLogicHtml({
    intro: "Potions are ranked by what one point of recovery costs. Prices come from the hub (cozy.markets and meso.watch listings and sales); the maths is potions/js/calc.js.",
    sections: [
      { title: "Cost per point", open: true, items: [
        { name: "Meso per point of HP or MP", formula: "cost per point = price / recovery value      lower is better\nprice = the lowest ask on the market for that item", note: "Items that restore both HP and MP are left out on purpose: one number could not rank them." },
        { name: "Ranking", formula: "rank = sort by cost per point (cheapest first), ties by name; HP and MP are ranked apart\ncheapest per type = first row of each", note: "NPC shop prices count as an ask when the item is sold there, so a potion you can buy from an NPC is never ranked behind a market ask that is higher." },
      ] },
      { title: "Price history and trend", items: [
        { name: "Trend", formula: "the price series is one point per day (median of sales and snapshots)\n7-day trend = price now / price 7 days ago - 1", note: "The same series feeds the Market Compass: potions are part of the base-inflation basket." },
        { name: "Sale tax", formula: "reselling keeps price * (1 - 0.03): buy below ask * 0.97 to make money on a flip" },
      ] },
    ] });
}
