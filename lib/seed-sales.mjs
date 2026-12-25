// Cash shop sales copied by hand from nexon.com, filed through the same ingest as the extension's captures (savePost -> crate pass -> NX catalog).
// Run at every hub start and safe to repeat: a post the hub already has (this copy or the extension's own capture) is never overwritten, and a
// later capture of the same post replaces this copy.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { savePost } from "./nexon-post.mjs";

// sale 49640, Mystery Fashion Crate from 2026-12-23: every reward with its published rate in percent
/** @type {[name: string, percent: number][]} */
export const RATES_49640 = [
  ["Silver Chain Hat", 2], ["Seraphim Suit", 2], ["Seraphim Dress", 2], ["Seraphim Cape", 1], ["Dark Seraphim", 1], ["Gold Angora Gatsby", 2], ["Silver Angora Gatsby", 2],
  ["Silver Angora Fur Dress", 2], ["Gold Angora Fur Dress", 2], ["White Fur Overcoat", 2], ["Snow Flake Hat", 2], ["Snowflake Knit", 2], ["Luxury Wristwatch", 1], ["Blizzard Stick", 1],
  ["Nordic Knitted Beanie", 2.5], ["Green Knitted Gumball", 2.5], ["Snow Bear Beanie", 2.5], ["Knit Flower Hairband", 1.5], ["Beanie Headphone", 2.5], ["Fashionable Checkerwear", 2.5],
  ["Red Layered Hooded Shirt", 2], ["All-Star Blue Jeans", 2.5], ["Natural Galoshes", 3], ["Celeste Blue Double Coat", 2.5], ["Navy Hoodie", 2.5], ["Blue Skinny Jeans", 2.5],
  ["Custom Blue High Tops", 2.5], ["Fur Vest", 2.5], ["Vintage Black Jeans", 2.5], ["White Boots", 2.5], ["Tiger-Print Cap", 2.5], ["Tiger-Print Scarf & Top", 2.5], ["Tiger-Print Leggings", 2.5],
  ['"Black Tie Affair" Dress Shirt', 2.5], ['"Black Tie Affair" Dress Pants', 2.5], ["Rabbit Fur Dress", 2], ["Pointed Double Coat", 2.5], ["Red Hip-Hop Pants", 2.5], ["Cold Sweat", 1],
  ["Jester Mask", 1], ["Pink Sunglasses", 1], ["Mini-Mini Slime", 1], ["Cotton Blanket", 1], ["Green Nymph Wing", 1], ["Brown Puppy Ears", 1.5], ["Puppy Slippers", 2], ["Puffram Hat", 2],
  ["Puffram Onesie", 2], ["Puffram Shoes", 2], ["Puffram Gloves", 2],
];

const post49640 = () => ({
  id: 49640, kind: "news", category: "sale", name: "Classic World Cash Shop Update: Dec. 23", live_date: "2026-12-22T16:00:00Z",
  summary: "Mystery Fashion Crate, December 23 to January 6 (copied by hand until the extension reads the post).",
  body: [
    "<h2>Mystery Fashion Crate</h2>",
    "<p>UTC: Wednesday, December 23 8:00 AM - Wednesday, January 6, 2027 7:59 AM</p>",
    "<p>Price (1): 3,500 NX</p>", "<p>Price (11): 38,500 NX 35,000 NX</p>", "<p>Duration: 7 days</p>",
    "<p>The crate contains one random equip item from the below list:</p>",
    `<p>${RATES_49640.map(([n]) => n.replace(/&/g, "&amp;")).join(", ")}.</p>`,
    "<p>Mystery Fashion Crate Rates</p>",
    "<table><tr><td>Item Name</td><td>Rate</td></tr>",
    ...RATES_49640.map(([n, r]) => `<tr><td>${n.replace(/&/g, "&amp;")}</td><td>${r}%</td></tr>`),
    "</table>",
  ].join("\n"),
});

/** @param {string} DATA the hub's data folder @returns {number} posts filed now (0 when they were all there) */
export function seedSales(DATA) {
  let filed = 0;
  for (const p of [post49640()]) {
    if (existsSync(join(DATA, "nexon", "posts", `${p.kind}-${p.id}.json`))) continue;
    savePost(DATA, p); filed++;
  }
  return filed;
}
