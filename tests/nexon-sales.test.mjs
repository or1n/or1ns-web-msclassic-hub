import assert from "node:assert/strict";
import { parseSalePage } from "../lib/nexon-sales.mjs";
const t = `Dec 1, 2026
CLASSIC WORLD CASH SHOP UPDATE: DEC. 2

MYSTERY FASHION CRATE UPDATE
UTC: Wednesday, December 2 8:00 AM - Wednesday, December 16 7:59 AM

Available in Classic World:

Mystery Fashion Crate
Price (1): 3,500 NX
Price (11): 38,500 NX 35,000 NX
Duration: 7 days

The Mystery Fashion Crate contains one random equip item from the below list:

Coastal Winter Wear and Frog Claw. Both items are Dyeable.

Pink Angel Wing Cap, Pink Angel Uniform, Pink Angel Wing Shoes, Pink Ribbon, and Pink Angel Syringe. All items are Dyeable.

Frog Claw can only be equipped with claw weapons.

See all the reward rates for this item here.
ONGOING SALES

MYSTERY STYLES UPDATE
UTC: Wednesday, November 25 8:00 AM - Wednesday, December 9 (Start of Maintenance)

Mystery Hair Coupon
Price: 5,500 NX
Duration: 14 days`;
const s = parseSalePage(t, { url: "u" });
const crate = s.find((x) => x.crate);
assert.equal(crate.start, "2026-12-02T08:00Z"); assert.equal(crate.end, "2026-12-16T07:59Z");
assert.deepEqual(crate.prices, [{ qty: 1, currency: "NX", amount: 3500, was: null }, { qty: 11, currency: "NX", amount: 35000, was: 38500 }]);
assert.equal(crate.duration, "7 days"); assert.deepEqual(crate.sets[0], ["Coastal Winter Wear", "Frog Claw"]); assert.equal(crate.sets[1].length, 5);
assert.ok(s.find((x) => x.title === "MYSTERY STYLES UPDATE").end.startsWith("2026-12-09"));
console.log("nexon-sales: passed");
