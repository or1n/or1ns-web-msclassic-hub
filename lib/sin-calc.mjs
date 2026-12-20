// The small calculators of the Thief Planner and workbook pages on the hub (ROADMAP B9): scroll paths, buying a part-scrolled listing, star sets,
// the workbook damage re-check, the market-file reader and the age of an import. Each part is optional; a bad number answers with an error text.
import { comparePaths, buyPartialCost, starSets, chance, cozyItemUrl, parseMarketExport, lowestPrice } from "../formulas/sin/math.mjs";
import { starDamage } from "../formulas/sin/damage.mjs";
import { freshness } from "../formulas/sin/freshness.mjs";

export const CALC_LIMITS = { checks: 200, marketChars: 4_000_000 };
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** @param {any} b @returns {any} */
export function runSinCalc(b) {
  const out = {};
  if (b.scrolls) {
    const s = b.scrolls;
    const paths = comparePaths({ clean: n(s.clean), scroll10: { price: n(s.s10) }, scroll60: { price: n(s.s60) }, scroll100: { price: n(s.s100) }, resale: n(s.resale), slotsLeft: Math.max(1, Math.floor(n(s.slots))) });
    out.paths = Object.keys(paths).map((k) => ({ label: paths[k].label, cost: paths[k].cost }));
  }
  if (b.buy) {
    const x = b.buy;
    try {
      const p = chance(n(x.odds));
      out.buy = { total: buyPartialCost({ listing: n(x.listing), slotsLeft: Math.max(0, Math.floor(n(x.open))), scrollPrice: n(x.scrollPrice), p, resale: n(x.resale) }) };
    } catch (e) { out.buy = { error: String(/** @type {any} */ (e)?.message || e).slice(0, 120) }; }
  }
  if (b.damage) {
    const d = b.damage;
    try { out.damage = starDamage({ wAtk: n(d.wAtk), luk: n(d.luk), strDex: n(d.strDex), attackPower: n(d.attackPower) || 30, crit: n(d.crit), critDmg: n(d.critDmg) }); } catch (e) { out.damage = { error: String(/** @type {any} */ (e)?.message || e).slice(0, 120) }; }
  }
  if (b.checks) out.checks = b.checks.slice(0, CALC_LIMITS.checks).map((c) => { try { return starDamage({ wAtk: n(c.wAtk), luk: n(c.luk), strDex: n(c.strDex), attackPower: n(c.attackPower) || 30, crit: n(c.crit), critDmg: n(c.critDmg) }).avg; } catch { return null; } });
  if (b.stars) out.stars = starSets(n(b.stars.target), n(b.stars.size));
  if (typeof b.market === "string") {
    try {
      out.market = parseMarketExport(b.market.slice(0, CALC_LIMITS.marketChars)).map((it) => ({ id: it.id, name: it.name, capturedAt: it.capturedAt, listings: it.listings.length, lowest: lowestPrice(it.listings), url: cozyItemUrl(it.id, "#listings") }));
    } catch (e) { out.market = { error: String(/** @type {any} */ (e)?.message || e).slice(0, 160) }; }
  }
  if (typeof b.freshnessOf === "string") out.freshness = freshness(b.freshnessOf.slice(0, 40));
  return out;
}
