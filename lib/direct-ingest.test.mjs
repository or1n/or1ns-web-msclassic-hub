import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileCrafting, fileNpcShops, fileLooksAvailable, fileFashion } from "./direct-ingest.mjs";
import { openDb } from "./db.mjs";
import { itemByMeowdbId, fileApiAnswer, marketOf, importMeowdbApiFolder } from "./meowdb-market.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "direct-"));
const read = (d, f) => JSON.parse(readFileSync(join(d, "reference", f), "utf8"));

test("crafting and NPC shops are filed as declared fields, junk is dropped", () => {
  const d = tmp();
  assert.equal(fileCrafting(d, { recipes: [] }).ok, false);
  const r = fileCrafting(d, { recipes: [{ discipline: "Smithing", kind: "Materials", level: 1, name: "Screwx10", exp: 3, ingredients: [{ name: "Iron", qty: 2 }, { qty: 1 }], cost: 100 }, { name: "no cost", discipline: "Smithing" }] });
  assert.deepEqual([r.ok, r.recipes], [true, 1]);
  const j = read(d, "crafting.json"); assert.equal(j.recipes[0].name, "Screw"); assert.equal(j.recipes[0].makes, 10); assert.equal(j.recipes[0].ingredients.length, 1);
  const s = fileNpcShops(d, { shops: [{ town: "T", title: "Lucy", map: "M", items: [{ name: "Red Potion", price: 50 }, { name: "x" }] }] });
  assert.equal(s.items, 1); assert.equal(read(d, "npc-shops.json").cheapest["red potion"].price, 50);
});

test("looks-available keeps starters and replaces the period it was sent", () => {
  const d = tmp();
  fileLooksAvailable(d, { rows: [{ kind: "hair", gender: "male", name: "Toben", source: "starter" }, { kind: "hair", gender: "male", name: "A", source: "mystery", period: 1, rate: 2 }] });
  fileLooksAvailable(d, { rows: [{ kind: "hair", gender: "male", name: "B", source: "mystery", period: 1, rate: 3 }] });
  assert.deepEqual(read(d, "looks-available.json").rows.map((r) => r.name), ["Toben", "B"]);
});

test("fashion merges by id and rebuilds the looks catalog", () => {
  const d = tmp();
  assert.equal(fileFashion(d, {}).ok, false);
  fileFashion(d, { items: [{ id: 1, name: "A" }], crates: [{ id: "c", opensOn: "2026-01-01" }], beauty: [{ kind: "signature", pools: { maleHair: [{ id: 30000, name: "Toben" }] } }] });
  const r = fileFashion(d, { items: [{ id: 1, name: "A2" }, { id: 2, name: "B" }] });
  assert.equal(read(d, "fashion-items.json").items.length, 2); assert.equal(read(d, "fashion-items.json").items[0].name, "A2"); assert.equal(read(d, "fashion-releases.json").crates.length, 1); assert.ok(r.looks >= 1);
});

test("meowdb api answers are filed into daily_prices and meowdb_market, and the one-time folder import matches", () => {
  const d = tmp(), db = openDb(join(d, "t.db"));
  db.prepare("INSERT INTO items (id, name, meowdb_id, updated_at) VALUES (5, 'Thing', 1660, 'x')").run();
  assert.equal(itemByMeowdbId(db, 1660).id, 5);
  assert.equal(fileApiAnswer(db, { url: "https://x/api/item-price-history?itemId=1660", json: { itemId: 1660, points: [{ day: "2026-10-07", low: 1, median: 2, high: 3, count: 4 }], soldCandles: [{ time: "2026-10-07T00:00:00Z", median: 9 }] } }, 5).filed, 2);
  fileApiAnswer(db, { url: "https://x/api/item-market-summary?itemId=1660", json: { itemId: 1660, condition: "clean", usual: 95000, priceChecks: 3606, last24h: { median: 1 } } }, 5);
  const m = marketOf(db, 5); assert.equal(m[0].usual, 95000); assert.equal(m[0].last24h.median, 1);
  mkdirSync(join(d, "research", "meowdb-api"), { recursive: true });
  writeFileSync(join(d, "research", "meowdb-api", "a.json"), JSON.stringify({ url: "https://x/api/item-price-history", json: { itemId: 1660, points: [{ day: "2026-10-08", median: 5 }] } }));
  writeFileSync(join(d, "research", "meowdb-api", "b.json"), JSON.stringify({ url: "https://x/api/item-price-history", json: { itemId: 777, points: [{ day: "2026-10-08", median: 5 }] } }));
  const r = importMeowdbApiFolder(db, d); assert.deepEqual([r.files, r.items, r.history_rows, r.unmatched], [1, 1, 1, 1]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM daily_prices WHERE item_id = 5").get().n, 3);
  db.close();
});
