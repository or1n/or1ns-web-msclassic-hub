# Game formulas and guide findings

Source: meowdb.com formula pages and guides (read Nov-Dec 2026). Code: `hub/formulas/game-formulas.mjs`, tests: `hub/formulas/game-formulas.test.mjs`.
Raw captures stay in the private `data/` folder; only the maths is in the repo.

## Formulas in code
Avoidability and monster hit chance, shield/claw guard, damage taken (incl. resist, Bless, Meso Guard), fall damage, knockback airtime,
animation time and attack speed tiers, one-minute damage and long-run DPS, walk/climb speed, ranges, accuracy, star retrieval and star cost per hour, scroll tiers and success odds.
Also in `js/game-tables.mjs`: EXP table and party EXP, death loss, meso piles, HP/MP, AP/SP, citizenship discounts, crafting levels, spawn capacity and kills per hour, pet levels, lifespan and feeding. Tests: `node/game-tables.test.mjs`.

## Assassin guide (Lv 30-70)
- Accuracy: Base ACC = floor((1.2 DEX + 2 Level + 0.6 LUK) x 0.25 + 15); level counts more than DEX; a miss still costs 2 stars and 16 MP.
- AP: DEX only up to the claw's DEX requirement (claw level), everything else LUK. Claw needs: Steel Guards 30/65, Bronze Guardian 35/75, Steel Slain 50/105, Black Scarab 70/145 (DEX/LUK).
- Gloves: 5 Attack scrolls beat 5 Crit Rate scrolls (Assassin's low total W.ATK makes each W.ATK strong); one W.ATK beats 1% Crit Rate.
- Level 35 female Thieves get Dark Avenger (+6 LUK, 10 slots), better than the Sauna Robe; tops/bottoms have no stat scrolls.
- Star running cost per hour (1,800 casts, max Claw Mastery 25% retrieval): Subi 810 ... Hwabi 2,700 mesos. First sets cost more than the upkeep.
- Slains: Steel Slain with more scrolled W.ATK beats an unscrolled Sapphire Slain.

## Clean variants (`scroll/variants.mjs`, data: `lib/variants-data.mjs`, `GET /api/variants`)
- Variant = clean stat minus base stat, on items with every base slot left. Which deltas exist comes from the market (30 days of asks, each listing once, plus every sale with stats from cozy.markets and meso.watch), not from an assumed roll range.
- Base stats: cozy.markets item data; meowdb.com fills the stats cozy lacks. A stat the base item lacks (W.ATK on gloves) is 0 on a clean item.
- Resale per state: median of at least 3 sales with the same slots and stat; otherwise the cheap end of fenced asks times the category's sold/ask ratio, only where listed.
- Per variant: buy, then the best plan (sell whenever it pays more), every first-slot scroll forced once; chaos is weighed on its real price and destroy chance.

## Complete Scrolling Guide
- Tiers: Lesser 100% +1, Intermediate 60% +2, Greater 10% +3, Chaos 10% +4 with 50% destroy on failure. Matches `scrolls-catalog.mjs`.
- Intermediate has the best expected gain (1.2); HP/MP ladders are +10/+15/+20/+25, so Lesser wins there (10 vs 9).
- 7 Intermediate scrolls: perfect 2.799%, most likely 5-6 successes; 7 Greater perfect is about 1 in 10 million.
- Cheapest per expected stat decides; temporary gear gets Lesser, permanent gear Intermediate. Claw and dagger scroll markets are separate.

## Analog forecast (formulas/analogs.mjs)

Every item's price history is cut into moments, one a week. For each moment the hub notes what the item looked like and what its real price
(inflation taken out) did over the next 30 days. An item is forecast from the 30 past moments of other items that looked most like it now:

- looks like: real growth a day over 14 and 30 days, price against its own 30-day level, age, units sold a day, burn = worn / (worn + listed),
  turnover = sold / (sold + listed), from a crate and its drop-rate percentile there (0 = rarest), and price level against the market median
- forecast = median outcome (q50); bad case q10; extreme case q90 (one in ten look-alikes did at least this); sure = share that went up
- price in 30 days = price x (1 + q50) x (1 + base inflation over 30 days); gain after tax = that x 0.97 - price; the same as a rate a day, an hour and a minute
- call: buy when the median keeps 5%+ after tax and 60%+ rose; sell when the median falls and 60%+ fell; hold otherwise
- nothing is capped: past extremes are real and show in q90 ("extreme" when q90 >= +100% real)

Equips also get the states that sell (sales of the last 60 days by slots left, clean = every slot of the item).
