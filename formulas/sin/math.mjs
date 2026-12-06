// Pure planner maths: scroll odds and expected cost, star sets, damage, market helpers.
// No DOM, no fetch. Every number that comes from the game must be passed in by the caller;
// this file contains no game data of its own.

// Expected meso cost to get ONE successful equip out of a scroll path.
//   C  price of a fresh clean item (0 if you already own it)
//   s  price of one scroll
//   p  success chance per scroll (0 < p <= 1)
//   k  successes still needed on this item (k >= 1)
//   R  resale value of an item destroyed by a failed scroll (0 if it cannot be sold)
// A failure destroys the item. A run = one fresh item scrolled until it fails or reaches k successes.
// Runs repeat until one reaches k successes; expected runs = 1 / p^k.
export function expectedCostToFinish({ C = 0, s, p, k, R = 0 }) {
  assertChance(p);
  assertCount(k);
  const pk = Math.pow(p, k);
  const scrollsPerRun = p >= 1 ? k : (1 - pk) / (1 - p);
  const failedRunChance = 1 - pk;
  const costPerRun = C + s * scrollsPerRun - R * failedRunChance;
  return costPerRun / pk;
}

// The four comparison paths from the planner brief, for one equip.
//   clean  price of a clean (0-scroll) item, s scroll price, slotsLeft = slots still open
// Returns expected cost per finished equip for each path, so budgets can be compared directly.
export function comparePaths({ clean, scroll10, scroll60, scroll100, resale = 0, slotsLeft }) {
  const paths = {};
  if (scroll10 && scroll10.price > 0) {
    paths.tenPercentUntilPass = {
      label: "Scroll a clean item with 10% scrolls until one passes",
      cost: expectedCostToFinish({ C: clean, s: scroll10.price, p: 0.1, k: 1, R: resale }),
    };
  }
  if (scroll60 && scroll60.price > 0 && slotsLeft > 0) {
    paths.sixtyPercentToFinish = {
      label: `Finish ${slotsLeft} slot(s) with 60% scrolls`,
      cost: expectedCostToFinish({ C: clean, s: scroll60.price, p: 0.6, k: slotsLeft, R: resale }),
    };
  }
  if (scroll100 && scroll100.price > 0 && slotsLeft > 0) {
    paths.hundredPercentToFinish = {
      label: `Finish ${slotsLeft} slot(s) with 100% scrolls`,
      cost: expectedCostToFinish({ C: clean, s: scroll100.price, p: 1, k: slotsLeft, R: resale }),
    };
  }
  return paths;
}

// Buying a listing that already has some slots used. You pay the listing price, then finish the rest.
//   listing  price asked for the item, slotsUsed already rolled, slotsTotal max slots
export function buyPartialCost({ listing, slotsLeft, scrollPrice, p, resale = 0 }) {
  if (slotsLeft <= 0) return listing;
  return listing + expectedCostToFinish({ C: 0, s: scrollPrice, p, k: slotsLeft, R: resale });
}

// How many items a budget buys, and what is left over.
export function affordable(budget, unitCost) {
  if (!(unitCost > 0)) return { count: 0, left: budget, unitCost: null };
  const count = Math.floor(budget / unitCost);
  return { count, left: budget - count * unitCost, unitCost };
}

// Stars: how many sets of `perSet` stars reach `target` stars.
export function starSets(target, perSet) {
  if (!(perSet > 0) || !(target > 0)) return { sets: 0, total: 0, over: 0 };
  const sets = Math.ceil(target / perSet);
  return { sets, total: sets * perSet, over: sets * perSet - target };
}

// Damage from the formula the planner uses. This is a CONVENTION, not verified against the game:
// max = (4 * primary + secondary) * weaponAttack * (1 + attackPct/100) * skillPct/100 * masteryPct/100 / 100
// Callers must show it as unverified until the constants are checked on a wiki.
export function maxDamage({ primary, secondary = 0, weaponAttack, attackPct = 0, skillPct = 100, masteryPct = 100 }) {
  const raw = 4 * primary + secondary;
  return (raw * weaponAttack * (1 + attackPct / 100) * (skillPct / 100) * (masteryPct / 100)) / 100;
}

// Scroll chance in the simulator: success rate of a scroll type as a fraction.
export function chance(percent) {
  const v = Number(percent) / 100;
  if (!Number.isFinite(v) || v <= 0 || v > 1) throw new RangeError(`bad success percent: ${percent}`);
  return v;
}

// Market: the cozy.markets item page for an item id.
export function cozyItemUrl(id, fragment = "") {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new RangeError(`bad item id: ${id}`);
  return `https://cozy.markets/items/${n}${fragment}`;
}

// Read an export written by the Chrome extension (extension/content.js).
export function parseMarketExport(json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  if (!data || data.format !== "msclassic-market-v1" || !Array.isArray(data.items)) {
    throw new Error("Not a planner market export (expected format msclassic-market-v1)");
  }
  return data.items.map((it) => ({
    id: Number(it.item_id),
    name: String(it.item_name || ""),
    source: String(it.source || ""),
    url: String(it.url || cozyItemUrl(it.item_id)),
    filter: it.filter || null,
    capturedAt: String(it.captured_at || ""),
    listings: Array.isArray(it.listings) ? it.listings : [],
    history: Array.isArray(it.history) ? it.history : [],
  }));
}

// Lowest listed price from parsed listings, or null if none has a numeric price.
export function lowestPrice(listings) {
  const prices = listings.map((l) => Number(l.price)).filter((n) => Number.isFinite(n) && n > 0);
  return prices.length ? Math.min(...prices) : null;
}

function assertChance(p) {
  if (!(p > 0 && p <= 1)) throw new RangeError(`success chance must be in (0, 1], got ${p}`);
}
function assertCount(k) {
  if (!Number.isInteger(k) || k < 1) throw new RangeError(`slots must be an integer >= 1, got ${k}`);
}
