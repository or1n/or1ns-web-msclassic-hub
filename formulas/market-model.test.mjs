import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { quantile, askBook, walkBook, calibrate, categoryPriors, daysToSell, priceForDays, availability, fitSurvival, DEFAULT_SURVIVAL } from "./market-model.mjs";
import { fitCalibration } from "../lib/market-calibration.mjs";
const close = (a, b, m, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${m}: ${a} != ${b}`);

assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
assert.equal(quantile([], 0.5), null);

// the ask book and what an order costs: you take the cheapest asks first and the price walks up
const now = Date.parse("2026-12-05T12:00:00Z");
const L = (price, stock, minsAgo) => ({ price, stock, listed_at: new Date(now - minsAgo * 60000).toISOString() });
const book = askBook([L(100, 2, 10), L(90, 1, 500), L(120, 5, 30)], { now });
assert.deepEqual(book.map((b) => b.price), [90, 100, 120]);
assert.equal(askBook([L(100, 2, 10), L(90, 1, 500)], { now, windowMin: 60 }).length, 1);
let w = walkBook(book, 1); close(w.cost, 90, "one unit"); close(w.avg, 90, "avg");
w = walkBook(book, 4); close(w.cost, 90 + 200 + 120, "four units walk up the book"); close(w.avg, 410 / 4, "avg of four"); assert.equal(w.last, 120);
w = walkBook(book, 20); assert.equal(w.got, 8); assert.equal(w.short, 12);
assert.ok(walkBook(book, 7).avg > walkBook(book, 1).avg, "a big order costs more per unit");

// sold against asked: sales at 70 while asks are around 100 means a seller gets about 0.7 of the ask
let c = calibrate({ soldPrices: Array(200).fill(70), soldTimes: ["2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"].concat(Array(198).fill("2026-12-02T00:00:00Z")), askPrices: Array(100).fill(100) }, { prior: 0.9, priorWeight: 50 });
close(c.raw, 0.7, "raw"); assert.ok(c.factor > 0.7 && c.factor < 0.9, "pulled toward the prior a little: " + c.factor);
close(c.perDay, 100, "200 sales over 2 days", 1e-9); close(c.clearDays, 1, "100 listed at 100 a day");
c = calibrate({ soldPrices: [70], soldTimes: [], askPrices: [100] }, { prior: 0.9, priorWeight: 50 });
assert.ok(c.factor > 0.88, "one sale hardly moves it");
assert.equal(calibrate({}).factor, 0.76);
const pri = categoryPriors([{ category: "A", raw: 0.5, n: 100 }, { category: "A", raw: 0.6, n: 100 }, { category: "A", raw: 0.7, n: 100 }, { category: "B", raw: 0.9, n: 100 }]);
close(pri.A, 0.6, "category prior"); assert.ok(!("B" in pri), "one item is not a category prior");

// how long a price waits: buyers take the cheapest first at perDay units a day
close(daysToSell(book, 90, 4), 0.25, "cheapest ask"); close(daysToSell(book, 120, 4), (3 + 1) / 4, "behind three units");
assert.equal(daysToSell(book, 90, 0), null);
assert.equal(priceForDays(book, 4, 0.25), 90); assert.equal(priceForDays(book, 4, 0.75), 100); assert.equal(priceForDays(book, 4, 100), 120);

// will the listing still be there? older is safer, a bargain goes faster, a longer wait is worse
const a = (o) => availability(o);
assert.ok(a({ ageH: 8 }) > a({ ageH: 0.5 }), "a listing that is already old is more likely to stay");
assert.ok(a({ ageH: 8, ratio: 0.6 }) < a({ ageH: 8, ratio: 1 }), "a bargain goes faster");
assert.ok(a({ ageH: 8, reactionMin: 120 }) < a({ ageH: 8, reactionMin: 10 }));
assert.ok(a({ ageH: 8 }) > 0.9 && a({ ageH: 8 }) <= 1);
close(a({ ageH: 8, reactionMin: 0 }), 1, "no wait, no loss");

// the table refits from observations and keeps defaults where there is too little data
const rows = Array.from({ length: 1000 }, (_, i) => ({ ageH: 0.5, ratio: 1, gone: i % 2, gapH: 2 }));
const fit = fitSurvival(rows, { min: 200 });
close(fit.goneByAge["0-1h"], 0.5, "refitted"); assert.equal(fit.goneByAge["12h+"], DEFAULT_SURVIVAL.goneByAge["12h+"]);

// the hub's fit, on a tiny database
const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, category TEXT);
  CREATE TABLE sales (id INTEGER PRIMARY KEY, item_id INTEGER, sold_at TEXT, price INTEGER, qty INTEGER);
  CREATE TABLE scans (id INTEGER PRIMARY KEY, item_id INTEGER, window_label TEXT, window_seconds INTEGER, captured_at TEXT, source TEXT, listing_count INTEGER);
  CREATE TABLE listings (id INTEGER PRIMARY KEY, scan_id INTEGER, item_id INTEGER, price INTEGER, stock INTEGER, listed_at TEXT, channel INTEGER, room INTEGER, shop TEXT);`);
db.prepare("INSERT INTO items VALUES (1, 'Test Scroll', 'Scrolls')").run();
for (let i = 0; i < 60; i++) db.prepare("INSERT INTO sales (item_id, sold_at, price, qty) VALUES (1, ?, 70, 1)").run(new Date(Date.parse("2026-12-01T00:00:00Z") + i * 36e5).toISOString());
db.prepare("INSERT INTO scans VALUES (1, 1, '24 hours', 86400, '2026-12-04T00:00:00Z', 'cozy.markets', 50)").run();
for (let i = 0; i < 50; i++) db.prepare("INSERT INTO listings (scan_id, item_id, price, stock, listed_at, channel, room, shop) VALUES (1, 1, 100, 1, '2026-12-03T20:00:00Z', 1, ?, 's')").run(i);
const cal = fitCalibration(db);
close(cal.items[1].raw, 0.7, "sold 70 against asked 100"); assert.ok(Math.abs(cal.items[1].factor - 0.7) < 0.05);
assert.ok(cal.items[1].perDay > 20 && cal.items[1].perDay < 30, "60 sales in 2.5 days");
assert.ok(cal.survival.fallback, "too few scan pairs: the defaults stay");

console.log("market model: ok");
