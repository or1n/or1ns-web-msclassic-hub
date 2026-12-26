import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "./db.mjs";
import { syncCatalogCrates } from "./catalog-crates.mjs";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "cc-")), DATA = join(dir, "data");
  mkdirSync(join(DATA, "cash-portfolio-market"), { recursive: true }); mkdirSync(join(DATA, "reference"), { recursive: true });
  writeFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), JSON.stringify({ meta: {}, crates: [{ id: "old", name: "Mystery Fashion Crate", window: "Wednesday, December 2 8:00 AM - Wednesday, December 16 7:59 AM", items: [] }], items: [{ name: "Old Hat", code: "01000001", icon: "x", crates: ["old"] }, { name: "Shared Hat", code: "01000002", icon: "y", crates: ["old"] }] }));
  writeFileSync(join(DATA, "reference", "crate-index.json"), JSON.stringify({ crates: [
    { crate: "Mystery Fashion Crate", start: "2026-12-02", end: "2026-12-16T07:59Z", items: [{ name: "Old Hat", rate: 0.02 }] },
    { crate: "Holiday Mystery Fashion Crate", start: "2026-12-16T08:00Z", end: "2026-12-30T07:59Z", url: "https://x/sale", rates_url: "https://x/rates", prices: [{ qty: 1, amount: 4900 }, { qty: 11, amount: 49000, was: 53900 }],
      items: [{ name: "Santa Boy Hat", rate: 0.02 }, { name: "Shared Hat", rate: 0.015 }, { name: "Santa Hat", rate: 0.02 }, { name: "No Such Item", rate: 0.01 }] }] }));
  const db = openDb(join(dir, "t.db"));
  db.exec("CREATE TABLE IF NOT EXISTS game_items (game_id INTEGER PRIMARY KEY, name TEXT, cash INTEGER)");
  const g = db.prepare("INSERT INTO game_items (game_id, name, cash) VALUES (?, ?, 1)");
  g.run(1007100, "Santa Boy Hat"); g.run(1007034, "Santa Hat"); g.run(1007165, "Santa Hat");
  return { db, DATA };
}

test("a crate the catalog does not have is added with dates, prices, rates and game item ids", () => {
  const { db, DATA } = fixture(); const r = syncCatalogCrates(db, DATA);
  assert.equal(r.changed, true); assert.deepEqual(r.added, ["Holiday Mystery Fashion Crate 2026-12-16"]);
  const cat = JSON.parse(readFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), "utf8")), c = cat.crates.at(-1);
  assert.equal(c.window, "Wednesday, December 16 8:00 AM - Wednesday, December 30 7:59 AM");
  assert.deepEqual([c.price_nx, c.price_11_nx], [4900, 49000]);
  assert.equal(c.items.find((i) => i.name === "Santa Boy Hat").rate, 2); assert.equal(c.items.find((i) => i.name === "Shared Hat").rate, 1.5);
  const boy = cat.items.find((i) => i.name === "Santa Boy Hat"); assert.equal(boy.code, "01007100"); assert.equal(boy.icon, "/data/icons/game/1007100.png"); assert.deepEqual(boy.crates, [c.id]);
  assert.deepEqual(cat.items.find((i) => i.name === "Shared Hat").crates, ["old", c.id], "an item already in the catalog just gains the crate");
  assert.equal(cat.items.find((i) => i.name === "Santa Hat").code, "01007034", "two cash items of one name: the first free one, and it is reported");
  assert.equal(r.ambiguous.length, 1); assert.deepEqual(r.missing, ["No Such Item"]);
  db.close();
});

test("running it again changes nothing", () => {
  const { db, DATA } = fixture(); syncCatalogCrates(db, DATA);
  const before = readFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), "utf8");
  assert.equal(syncCatalogCrates(db, DATA).changed, false); assert.equal(readFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), "utf8"), before); db.close();
});

import { crateItemIds } from "./catalog-crates.mjs";
test("the hub ids of a crate's items, by game id first and by name second", () => {
  const { db, DATA } = fixture(); syncCatalogCrates(db, DATA);
  const it = db.prepare("INSERT INTO items (id, name, category, site_category, game_id, updated_at) VALUES (?, ?, 'Other', 'Cash', ?, '2026-12-01')");
  it.run(501, "Santa Boy Hat", 1007100); it.run(502, "Shared Hat", null); it.run(503, "Santa Hat", 1007034);
  const r = crateItemIds(db, DATA, "holiday-12-16");
  assert.equal(r.name, "Holiday Mystery Fashion Crate");
  const by = Object.fromEntries(r.items.map((i) => [i.name, i.id]));
  assert.equal(by["Santa Boy Hat"], 501, "by game id"); assert.equal(by["Shared Hat"], 502, "by name"); assert.equal(by["Santa Hat"], 503); assert.equal(by["No Such Item"], null);
  assert.equal(r.items.find((i) => i.name === "Santa Boy Hat").rate, 2);
  assert.equal(crateItemIds(db, DATA, "nope"), null); db.close();
});

test("a crate that is in the catalog twice is folded into one by its item codes", () => {
  const { db, DATA } = fixture(); syncCatalogCrates(db, DATA);
  const file = join(DATA, "cash-portfolio-market", "catalog.json"), cat = JSON.parse(readFileSync(file, "utf8")), first = cat.crates.at(-1);
  cat.crates.push({ ...first, id: "twin", name: "Mystery Fashion Crate" });
  for (const i of cat.items) if (i.crates.includes(first.id)) i.crates.push("twin");
  writeFileSync(file, JSON.stringify(cat));
  assert.equal(syncCatalogCrates(db, DATA).changed, true);
  const after = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(after.crates.map((c) => c.id), ["old", first.id]);
  assert.deepEqual(after.crates.at(-1).aliases, ["twin"]);
  assert.equal(after.items.length, cat.items.length, "no item is lost");
  assert.equal(after.items.some((i) => i.crates.includes("twin")), false);
  db.close();
});

test("a crate gets its own picture from the game files", () => {
  const { db, DATA } = fixture();
  db.prepare("INSERT INTO game_items (game_id, name, cash) VALUES (5222004, 'Holiday Mystery Fashion Crate', 1)").run();
  db.prepare("INSERT INTO game_items (game_id, name, cash) VALUES (1060000, 'Holiday Mystery Fashion Crate', 1)").run();
  syncCatalogCrates(db, DATA);
  const cat = JSON.parse(readFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), "utf8"));
  assert.equal(cat.crates.at(-1).icon, "/data/icons/game/5222004.png");
  db.close();
});
