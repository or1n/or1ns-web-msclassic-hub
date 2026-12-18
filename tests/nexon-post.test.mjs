import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDyeable, htmlToText, pageText, savePost, listPosts, getPost } from "../lib/nexon-post.mjs";
import { parseSalePage } from "../lib/nexon-sales.mjs";
import { parseRatesPage } from "../lib/nexon-rates.mjs";

const sale = { kind: "news", id: 49468, category: "sale", name: "Classic World Cash Shop Update: Dec. 16", live_date: "2026-12-15T16:00:00Z", summary: "Holiday Mystery Fashion Crate!",
  body: `<div class="cms-ms"><h1>Holiday Mystery Fashion Crate</h1><p>UTC: Wednesday, December 16 8:00 AM - Wednesday, December 30 7:59 AM</p><p>Available in Classic World:</p><p>Holiday Mystery Fashion Crate<br>Price (1): 4,900 NX<br>Price (11): 53,900 NX 49,000 NX<br>Duration: 7 days</p><p>The Holiday Mystery Fashion Crate contains one random festive equip item from the below list:</p><p>Santa Boy Hat, Santa Boy Overall and Santa Sack. All items are Dyeable.</p><script>alert(1)</script></div>` };
const rates = { kind: "general-post", id: 49178, category: "general posts", name: "Holiday Mystery Fashion Crate Rates", live_date: "2026-12-15T16:00:00Z",
  body: `<div><h1>Holiday Mystery Fashion Crate Rates</h1><p>Holiday Mystery Fashion Crate:</p><p>Price (1): 4,900 NX<br>Price (11): 53,900 NX 49,000 NX</p><table><tr><td>Item Name</td><td>Rate</td></tr><tr><td>Santa Sack</td><td>2.00%</td></tr><tr><td>Santa Boy Hat</td><td>98.00%</td></tr></table></div>` };

assert.ok(!/alert/.test(htmlToText(sale.body)), "scripts are dropped");
const s = parseSalePage(pageText(sale), { url: "u" });
assert.equal(s.length, 1); assert.equal(s[0].title, "HOLIDAY MYSTERY FASHION CRATE"); assert.deepEqual(s[0].prices.map((x) => x.amount), [4900, 49000]); assert.equal(s[0].start.slice(0, 10), "2026-12-16");
const r = parseRatesPage(pageText(rates), { url: "u" });
assert.equal(r.items.length, 2); assert.equal(r.items[0].rate, 0.02); assert.equal(r.crate, "Holiday Mystery Fashion Crate");

const dir = mkdtempSync(join(tmpdir(), "nexon-post-"));
assert.equal(savePost(dir, sale).changed, true); assert.equal(savePost(dir, sale).changed, false, "same text twice changes nothing");
savePost(dir, rates);
assert.ok(existsSync(join(dir, "reference", "www.nexon.com", "pages", "maplestory-general-post-49178.json")));
assert.equal(listPosts(dir).length, 2); assert.equal(listPosts(dir, { kind: "general-post" })[0].id, 49178); assert.equal(getPost(dir, "news", 49468).name, sale.name); assert.equal(getPost(dir, "news", 1), null);
assert.deepEqual(parseDyeable("DYEABLE ITEMS\n\nIntro sentence.\n\nITEMS DYEABLE WITH PALETTES\n\nSanta Sack\nBlue Cap\n\nSanta Sack"), ["Santa Sack", "Blue Cap"]);
console.log("ok");
