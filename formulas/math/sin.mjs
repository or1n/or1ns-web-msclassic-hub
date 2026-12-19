// Sin Builder: the equations behind the damage numbers, the upgrade ranking and the whole-build search.
const mathLogicHtml = (spec) => spec;   // the server returns the panel as data; the page draws it with mathLogicHtml
import { RESALE } from "../sin/build.mjs";

export function sinMath() {
  return mathLogicHtml({
    intro: "The damage formula is the workbook's (meowdb damage guide). The market parts use real listings and sales from the hub. The maths lives in the hub: hub/formulas/sin/damage.mjs (constants), build.mjs and optimize.mjs (the search); the Sin Builder only draws it.",
    sections: [
      { title: "Damage per star throw", open: true, items: [
        { name: "Min, max and average", formula: "min = wATK * ( 0.8 + ( LUK * 1.925 + STR + DEX ) / 100 + attackPower / 50 )\nmax = wATK * ( 1.0 + ( LUK * 2.5   + STR + DEX ) / 100 + attackPower / 50 )\naverage = ( min + max ) / 2 * ( 1 + critRate * critDamage )", note: "1.925 = claw mastery 0.77 * star multiplier 2.5. attackPower is Claw Mastery plus potion." },
        { name: "Value of +1 of a stat", formula: "gain(stat) = average( build with stat + 1 ) - average( build )", note: "Shown in 'The numbers behind the plan'. It is why 10% scrolls on gloves and a crit scroll can beat plain attack." },
        { name: "Base DEX rule", formula: "baseDEX = max( 0, 50 - gearDexFree - gearDexReq, 40 - gearDexFree )      every other AP goes to LUK" },
      ] },
      { title: "What a scroll gives", items: [
        { name: "Expected gain per slot", formula: "E = success * gain       Lesser: 1.00 * 1     Intermediate: 0.60 * 2 = 1.20     Greater: 0.10 * 4 = 0.40     Chaos: 0.10 * 5 = 0.50", note: "A failed scroll still uses the slot (no recovery). Chaos also destroys the item on half of its failures." },
        { name: "Cost per expected point", formula: "cost per point = ( scroll price + (1 - success) * destroyChance * item price ) / ( success * gain )" },
        { name: "Count-on damage", formula: "'count on' = the damage you reach 9 times in 10 (the 10th percentile of the outcome)\nexact over every pass/fail combination of the scrolls chosen" },
      ] },
      { title: "Best next step and the whole build", items: [
        { name: "Greedy suggestions", formula: "for every change (swap a piece, add scrolls, change stars): cost = price of what you buy - what you get for what you sell\ngain = average damage after - average damage before\nrank by gain per million meso", note: "Only gear you own can be sold." },
        { name: "Selling what you replace", formula: "credit = price * (1 - fee) * sale share      fee = " + (RESALE.fee * 100) + "%      sale share = what a sale pays against the asked price (measured by the hub: " + (RESALE.share * 100).toFixed(0) + "% now)" },
        { name: "Whole-build search", formula: "for each slot, every option: keep, wear nothing, or any market piece (clean, pre-scrolled, finished) with the best scroll mix\nbeam search over slots, keeping the best 'average damage for each cost bucket' (150 buckets)\nresult: most damage for the budget, damage you can count on, cheapest build for each damage level", note: "Tested against brute force and against the build calculator (computeBuild)." },
      ] },
      { title: "Prices over time (inflation and deflation)", items: [
        { name: "Where to look", formula: "Market: inflation per day from the whole history, the price curve of a crate (buy at the low, sell after the sale ends), and which items beat inflation.", note: "Gear and scroll prices inflate with the market; crate fashion deflates while a crate is on sale and recovers after." },
      ] },
    ] });
}
