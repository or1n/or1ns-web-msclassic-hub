import assert from "node:assert/strict";
import { parseRatesPage } from "../lib/nexon-rates.mjs";
const t = `GENERAL POST\nMYSTERY FASHION CRATE RATES\n\nMystery Fashion Crate:\n\nPrice (1): 3,500 NX\nPrice (11): 38,500 NX 35,000 NX\n\nItem Name\tRate\nGothic Mini Hat\t2.00%\nFrog Claw\t98.00%\n\t100.00%\nPLAY NOW`;
const r = parseRatesPage(t, { url: "u" });
assert.equal(r.items.length, 2); assert.equal(r.items[1].rate, 0.98); assert.equal(r.total, 1); assert.equal(r.crate, "Mystery Fashion Crate");
assert.deepEqual(r.prices[1], { qty: 11, amount: 35000, was: 38500 });
console.log("nexon-rates: passed");
