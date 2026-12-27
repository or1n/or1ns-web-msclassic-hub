import test from "node:test";
import assert from "node:assert/strict";
import { variantStat } from "../../routes-tables.mjs";
import { soldAwareMarket } from "./variants.mjs";
import { buildMarket, merchRank } from "./engine.mjs";
import { priceForSlots } from "./hot.mjs";
import { priceGaps } from "./merch.mjs";
import { runLab } from "../../lib/scroll-calc.mjs";

const asks = (price, g, s = 7, n = 3) => Array.from({ length: n }, () => ({ price, slots: s, stats: { watk: g, slots: s }, listed_at: new Date().toISOString() }));

test("clean variants: a resale pays the 3% tax, from asks and from sales", () => {
  const book = { slots: 7, base: 20, variants: [{ g: 20, delta: 0, label: "base", price: 500000, asks: 3, sold: 0 }], scrolled: [] };
  const sc = [{ label: "L", success: 1, gain: 0, price: 1e12 }];
  const fromAsks = variantStat({ stat: "watk", book, scrolls: sc, asks: asks(1000000, 20), sold: [] }).routes[0];
  assert.equal(Math.round(fromAsks.value), 970000);
  assert.equal(Math.round(fromAsks.profit), 470000);
  const fromSales = variantStat({ stat: "watk", book, scrolls: sc, asks: [], sold: asks(2000000, 20) }).routes[0];
  assert.equal(Math.round(fromSales.value), 1940000);
});

test("sold-aware market takes the market's fee off the sold median", () => {
  const m = soldAwareMarket(buildMarket([], { fee: 0.03 }), asks(100, 5, 0), { stat: "watk" });
  assert.equal(m.price(0, 5).value, 97);
});

test("capital cap counts the price plus the scrolls", () => {
  const market = { price: (s, g) => ({ value: g >= 11 ? 1000 : 100, conf: "listed" }) };
  const scrolls = [{ label: "L", success: 1, gain: 1, price: 200 }];
  const listings = [{ price: 300, slots: 1, stats: { watk: 10 } }];
  assert.equal(merchRank({ listings, scrolls, market, capital: 400 }).length, 0);
  assert.equal(merchRank({ listings, scrolls, market, capital: 500 }).length, 1);
});

test("several scrolls are priced by walking the ask book", () => {
  const [sc] = priceForSlots([{ price: 100, book: [{ price: 100, stock: 1 }] }], 3, { walkBook: () => ({ avg: 250, short: 2 }) });
  assert.equal(sc.price, 250);
  assert.equal(sc.bookShort, true);
});

test("price gaps only offers the fresh listings, priced against all of them", () => {
  const all = [...asks(1000, 5, 0), { price: 100, slots: 0, stats: { watk: 5 } }];
  assert.equal(priceGaps(all, { from: [] }).length, 0);
  assert.equal(priceGaps(all, { from: [all[3]] }).length, 1);
});

test("ladder sell value is the strict market after tax, not an interpolated guess", () => {
  const listings = [...asks(100000, 20), ...asks(9000000, 30, 0)];
  const scrolls = [{ label: "L", success: 1, gain: 1, price: 1000 }];
  const st = { stat: "watk", maxSlots: 7, sellQ: 25, fee: 3, low: 1, high: 2000, destroy: 0, riskTol: 0, capital: 0, ageMinutes: 60, base: 20, npc: 0, target: null };
  const row = runLab({ listings, st, scrolls }).ladder.find((r) => r.target === 30);
  assert.equal(Math.round(row.sell), 8730000);
});
