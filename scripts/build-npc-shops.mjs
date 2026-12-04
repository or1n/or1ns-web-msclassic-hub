import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseNpcShops, npcPrices } from "../lib/npc-shops.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "data", "reference");
const page = JSON.parse(readFileSync(join(ROOT, "meowdb.com", "pages", "npc-shops.json"), "utf8"));
const shops = parseNpcShops(page.text);
writeFileSync(join(ROOT, "npc-shops.json"), JSON.stringify({ captured_at: page.captured_at, source: page.url, shops, cheapest: npcPrices(shops) }, null, 1));
console.log(shops.length, "shops,", shops.reduce((a, s) => a + s.items.length, 0), "items,", shops.filter((s) => !s.active).length, "inactive");
