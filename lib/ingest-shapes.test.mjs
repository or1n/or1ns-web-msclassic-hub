import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBody, hasShape } from "./ingest-shapes.mjs";

const good = (path, body) => assert.deepEqual(checkBody(path, body), { ok: true }, path);
const bad = (path, body) => { const r = checkBody(path, body); assert.equal(r.ok, false, path); assert.ok(r.error, path); };

test("catalog: items list", () => {
  good("/api/catalog", { items: [{ id: 2000000, name: "Red Potion", category: "Use", favorite: false, last_scanned: null, lowest: 120, listings: 3, usual: null, crate: null, source: "cozy.markets" }] });
  bad("/api/catalog", { items: "nope" });
  bad("/api/catalog", { items: Array.from({ length: 20001 }, () => ({})) });
});
test("ingest: v3 format with items", () => {
  good("/api/ingest", { format: "msclassic-market-v3", source: "cozy.markets", window: "24 hours", window_seconds: 86400, captured_at: "2026-01-01T00:00:00Z", items: [{ item_id: 5, item_name: "x", listings: [] }] });
  bad("/api/ingest", { format: "msclassic-market-v3" });
});
test("item-detail: needs a positive id", () => {
  good("/api/item-detail", { id: 1002, name: "Cap", level: 10, type: "Equip", base_stats: { price: 5 }, stat_ranges: { str: [1, 3] } });
  bad("/api/item-detail", { name: "Cap" });
  bad("/api/item-detail", { id: -4 });
});
test("item-places: rows list", () => {
  good("/api/item-places", { rows: [{ id: 3, cat: "Equip", sub: "Cap", job: null, lvl: null }] });
  bad("/api/item-places", { rows: [1, 2] });
});
test("relink: from and to are positive ids", () => {
  good("/api/items/relink", { from: 7, to: 8 });
  bad("/api/items/relink", { from: 0, to: 8 });
});
test("market-snapshot: item_id and stats", () => {
  good("/api/market-snapshot", { item_id: 9, stats: { count: 4, low: 1 }, source: "cozy.markets" });
  bad("/api/market-snapshot", { item_id: 9 });
});
test("sales: item_id and rows", () => {
  good("/api/sales", { item_id: 9, rows: [{ sold_at: "2026-01-01", price: 500, qty: 1 }] });
  bad("/api/sales", { item_id: "abc", rows: [] });
});
test("price-points: source and points", () => {
  good("/api/price-points", { source: "meso.watch", captured_at: "2026-01-01T00:00:00Z", context: { url: "https://meso.watch/", complete: false }, points: [{ name: "Elixir", usual: 10 }] });
  bad("/api/price-points", { source: "", points: [] });
  bad("/api/price-points", { source: "cozy.markets", points: {} });
});
test("icons/<id>: base64 data", () => {
  good("/api/icons/2000000", { data_base64: "iVBORw0KGgo=", source_url: "https://cozy.markets/api/icons/2000000.png" });
  bad("/api/icons/2000000", { source_url: "x" });
  bad("/api/icons/2000000", { data_base64: "A".repeat(2 * 1024 * 1024 + 1) });
});
test("jobs/<id>: status object", () => {
  good("/api/jobs/0123456789", { status: "done", progress: "done", result: { count: 1 } });
  bad("/api/jobs/0123456789", "text");
});
test("pace: host and kind", () => {
  good("/api/pace", { host: "cozy.markets", kind: "limit", status: 429, wait_ms: 1000 });
  bad("/api/pace", { host: "cozy.markets", kind: "slow" });
});
test("meso-prices: currency and per_1k", () => {
  good("/api/meso-prices", { source: "g2g.com", server: "windia", sort: "", url: "https://www.g2g.com/x", per_1k: 1.2, currency: "USD" });
  bad("/api/meso-prices", { per_1k: 1.2, currency: "usd" });
});
test("meowdb/card, classicrank page, megaphone, rate-limits, ext-log, external-ids", () => {
  good("/api/meowdb/card", { html: "<html></html>", url: "https://meowdb.com/msclassic/item-db/2000000" });
  bad("/api/meowdb/card", { url: "x" });
  good("/api/classicrank/page", { url: "https://classicrank.com/x", html: "<p>a</p>" });
  bad("/api/classicrank/page", { url: "x", html: "" });
  good("/api/megaphone", { url: "https://kerning.gg/x", text: "Selling 7-day median" });
  bad("/api/megaphone", { url: "x" });
  good("/api/rate-limits", { host: "cozy.markets", path: "/api/items", wait_ms: 5000, at: "2026-01-01T00:00:00Z" });
  bad("/api/rate-limits", { path: "/x" });
  good("/api/ext-log", { lines: [{ t: 1, msg: "hello" }] });
  bad("/api/ext-log", { lines: [] });
  good("/api/external-ids", { source: "kerning.gg", rows: [{ id: 1, name: "a" }] });
  bad("/api/external-ids", { source: "X", rows: [] });
});
test("research capture, api-capture, mesowatch item", () => {
  good("/api/crafting", { recipes: [{ discipline: "Smithing", kind: "Materials", level: 1, name: "Bronze Ingot", exp: 3, ingredients: [{ name: "Bronze Ore", qty: 5 }], cost: 100, available: true }] });
  bad("/api/crafting", { recipes: [] });
  good("/api/npc-shops", { shops: [{ town: "T", title: "S", items: [{ name: "Red Potion", price: 50 }] }] });
  bad("/api/npc-shops", { shops: "x" });
  good("/api/looks-available", { rows: [{ kind: "hair", gender: "male", name: "Toben", source: "starter" }] });
  good("/api/item-index", { rows: [{ top: "Equip", sub: "Hat", name: "X", level: 10 }], links: [{ id: 1, name: "X" }] });
  good("/api/fashion", { items: [{ id: 1 }] });
  bad("/api/fashion", { items: 5 });
  good("/api/meowdb/api-capture", { url: "https://meowdb.com/api/item-price-history", page: "https://meowdb.com/", json: { points: [] }, name: null, world: "Windia" });
  bad("/api/meowdb/api-capture", { json: {} });
  good("/api/mesowatch/item", { id: "basil:02044701", rows: null, history: [{ date: "2026-01-01", median: 5 }] });
  bad("/api/mesowatch/item", { rows: [] });
});
test("unknown paths pass; known paths are listed", () => {
  good("/api/anything-else", 5);
  assert.equal(hasShape("/api/catalog"), true);
  assert.equal(hasShape("/api/icons/12"), true);
  assert.equal(hasShape("/api/overview"), false);
});
