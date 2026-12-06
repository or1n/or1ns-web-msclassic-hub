import assert from "node:assert/strict";
import { hotWays } from "./hot.mjs";
import { walkBook, availability } from "../market-model.mjs";
const now = Date.parse("2026-12-05T12:00:00Z"), mins = (m) => new Date(now - m * 60000).toISOString();
const L = (price, s, g, m) => ({ price, slots: s, stats: { watk: g, slots: s }, stock: 1, listed_at: mins(m) });
const listings = [];
for (let i = 0; i < 6; i++) listings.push(L(100000 + i * 1000, 7, 20, 300 + i * 10), L(120000 + i * 1000, 6, 22, 400 + i * 10), L(150000 + i * 1000, 5, 24, 500 + i * 10), L(70000 + i * 1000, 6, 20, 600 + i * 10));
listings.push(L(60000, 7, 20, 200));
const scrolls = [{ label: "lesser", success: 1, gain: 2, price: 3000, tier: "lesser" }];
const mk = (cal, sc = scrolls) => [{ item: { id: 1, name: "Test Claw", category: "Claw" }, listings, maxSlots: 7, base: { watk: 20 }, scrollsByStat: { watk: sc }, cal }];
const model = { walkBook, availability };

const plain = hotWays(mk(null), { mode: "all", freshMinutes: 400, now, model });
const calibrated = hotWays(mk({ factor: 0.7, perDay: 10, clearDays: 4, homogeneous: true }), { mode: "all", freshMinutes: 400, now, model });
assert.ok(plain.length && calibrated.length);
assert.ok(calibrated[0].profit < plain[0].profit, "sales pay less than the asks, so the average profit falls: " + calibrated[0].profit + " vs " + plain[0].profit);
assert.ok(Math.abs(calibrated[0].askProfit - plain[0].profit) < 1, "the old (ask) number is still reported");
assert.equal(calibrated[0].factor, 0.7);
assert.ok(calibrated[0].sellDays > 0 && calibrated[0].perDay === 10, "time to sell comes from sales per day");
// gear: the share is a stress case, not the average profit
const gear = hotWays(mk({ factor: 0.7, stress: 0.7, perDay: 10, clearDays: 4 }), { mode: "all", freshMinutes: 400, now, model });
assert.ok(Math.abs(gear[0].profit - plain[0].profit) < 1, "gear profit is still taken at the asks");
assert.ok(gear[0].robustValues.stress < gear[0].profit, "the stress case is lower");
assert.ok(gear[0].robust <= gear[0].robustValues.stress + 1e-9, "trust counts the stress case");

// availability is reported and older listings are safer
const w = hotWays(mk(null), { mode: "all", freshMinutes: 400, now, model, reactionMin: 30 });
assert.ok(w[0].pAvail > 0 && w[0].pAvail <= 1);
const young = availability({ ageH: 0.3 }), old = availability({ ageH: 10 });
assert.ok(old > young);

// a thin scroll book: a full set of scrolls costs more than the cheapest one
const book = [{ price: 3000, stock: 1 }, { price: 9000, stock: 10 }];
const dear = hotWays(mk(null, [{ ...scrolls[0], book }]), { mode: "all", freshMinutes: 400, now, model });
assert.ok(dear.length === 0 || dear[0].profit < plain[0].profit, "buying 7 scrolls walks up the book");
const noModel = hotWays(mk(null, [{ ...scrolls[0], book }]), { mode: "all", freshMinutes: 400, now });
assert.ok(noModel.length && noModel[0].profit === plain[0].profit, "without the model the scroll price is the plain one");

// steady keeps only ways that will probably still be there
const steady = hotWays(mk(null), { mode: "steady", now, model, minAvail: 0.99999 });
assert.equal(steady.length, 0);
console.log("hot: ok");
