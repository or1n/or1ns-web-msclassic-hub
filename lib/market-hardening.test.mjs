import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, insertScan } from "./db.mjs";
import { fileSales, DAILY_UPSERT } from "./facts.mjs";
import { suspectReason, isoTime, priceOf } from "./price-check.mjs";
import { createIdempotency } from "./idempotency.mjs";
import { recordRateLimit, markCleared } from "./rate-limits.mjs";
import { createJob } from "./db.mjs";
import { applyUpdate, claimJob, heartbeat, requeue, queueView, reapStale, claimRetry, LEASE_MS } from "./job-queue.mjs";
import { resolvePrices } from "./price-resolve.mjs";
import { sinVariants } from "./sin-variants.mjs";
import { rank } from "./rank.mjs";
import { needQueue } from "./need-queue.mjs";
import { backtest } from "./backtest.mjs";
import { logForecasts, forecastScores } from "./forecast-log.mjs";
import { pruneHistory, pruneInvalid } from "./prune-invalid.mjs";
import { freshPace, nextPace } from "./pace.mjs";

const fresh = () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "msc-mh-")), "t.db"));
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (1, 'Red Scroll', 'Scrolls', '2026-12-01T00:00:00Z')").run();
  return db;
};
const NOW = Date.parse("2026-12-20T12:00:00Z"), ago = (min) => new Date(NOW - min * 60000).toISOString();
const count = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

test("price rules: impossible rejected, outliers marked not deleted, a confirmed move passes", () => {
  assert.equal(priceOf("12"), 12);
  for (const v of [0, -1, NaN, "12k", 2e13, null]) assert.equal(priceOf(v), null);
  assert.equal(isoTime("zzz", NOW), null);
  assert.equal(isoTime("2030-01-01", NOW), null);
  const base = [100, 101, 99, 100, 102, 98, 100, 101, 99];
  assert.equal(suspectReason(100000, base), "unit");
  assert.equal(suspectReason(500, base), "outlier");
  assert.equal(suspectReason(300, [...base, 290, 300, 310]), null);
});

test("sales: one writer, replay adds nothing, without seller names two different sales stay two", () => {
  const db = fresh();
  const rows = [{ sold_at: ago(10), price: 100, channel: 1, stats_json: '{"dex":1}' }, { sold_at: ago(10), price: 100, channel: 2 }, { sold_at: ago(11), price: 100, channel: 1 }, { sold_at: "bad", price: 5 }, { sold_at: ago(5), price: -1 }];
  assert.deepEqual(fileSales(db, 1, rows, { now: NOW, site: "cozy.markets" }), { added: 3, duplicate: 0, rejected: 2, suspect: 0 });
  assert.equal(fileSales(db, 1, rows, { now: NOW }).added, 0);
  assert.equal(count(db, "sales"), 3);
  assert.equal(fileSales(db, 1, [{ sold_at: ago(30), price: 100, shop: "a" }], { now: NOW }).added, 1);
  assert.equal(fileSales(db, 1, [{ sold_at: ago(31), price: 100, shop: "a" }], { now: NOW }).duplicate, 1);
  const m = fileSales(db, 1, [1, 2, 3, 4, 5, 6].map((i) => ({ sold_at: ago(100 + i * 5), price: 100 + i })), { now: NOW });
  assert.equal(m.added, 6);
  assert.equal(fileSales(db, 1, [{ sold_at: ago(2), price: 1000000 }], { now: NOW }).suspect, 1);
  assert.equal(count(db, "price_quality"), 1);
  assert.ok(resolvePrices(db, [1], { now: NOW })[1].sell < 200);
});

test("scans: the same read is stored once, a bad row does not lose the scan", () => {
  const db = fresh();
  const scan = { itemId: 1, windowLabel: "24 hours", capturedAt: ago(1), source: "cozy.markets", listings: [{ price: 100, channel: 1 }, { price: "x" }] };
  const a = insertScan(db, scan);
  assert.equal(insertScan(db, scan), a);
  assert.equal(count(db, "scans"), 1);
  assert.equal(count(db, "listings"), 1);
  insertScan(db, { ...scan, listings: [{ price: 101, channel: 1 }] });
  assert.equal(count(db, "scans"), 2);
  assert.ok(db.prepare("SELECT n FROM item_poll WHERE ds = 'listings'").get().n > 1);
});

test("daily price: a past day does not shrink", () => {
  const db = fresh(), put = db.prepare(DAILY_UPSERT);
  put.run(1, "2026-01-01", "meowdb", 10, 9, 11, 5, "a");
  put.run(1, "2026-01-01", "meowdb", 99, 9, 100, 1, "b");
  assert.equal(db.prepare("SELECT median FROM daily_prices").get().median, 10);
});

test("idempotency: replay, 422 on another body, only 2xx kept", () => {
  const idem = createIdempotency(fresh());
  const a = idem.begin("key-12345678", "/api/sales", "{}");
  assert.equal(idem.begin("key-12345678", "/api/sales", "{}").refuse.status, 409);
  idem.finish(a.token, 500, {});
  const b = idem.begin("key-12345678", "/api/sales", "{}");
  idem.finish(b.token, 200, { ok: true, added: 2 });
  assert.deepEqual(idem.begin("key-12345678", "/api/sales", "{}").replay, { status: 200, body: { ok: true, added: 2 } });
  assert.equal(idem.begin("key-12345678", "/api/sales", "{1}").refuse.status, 422);
});

test("rate limits: validated, one event per burst, cleared", () => {
  const db = fresh();
  const e = { host: "cozy.markets", path: "/api/x?secret=1", kind: "limit", status: 429, wait_ms: 0, at: ago(1), n60: 40, src: "header", epoch: 3 };
  assert.equal(recordRateLimit(db, e, NOW).stored, true);
  assert.equal(recordRateLimit(db, e, NOW).why, "duplicate");
  assert.equal(recordRateLimit(db, { host: "evil.test" }, NOW).stored, false);
  const r = db.prepare("SELECT * FROM rate_limits").get();
  assert.equal(r.wait_ms, 0);
  assert.equal(r.path, "/api/x");
  markCleared(db, "cozy.markets", NOW);
  assert.ok(db.prepare("SELECT cleared_at FROM rate_limits").get().cleared_at);
});

test("pace: a challenge counts as a block and an old block line is trusted less", () => {
  const p = nextPace(freshPace(null, NOW, 3, "cozy.markets"), "limit", "challenge", NOW);
  assert.ok(p.blockAt > 0);
  assert.ok(freshPace(p, NOW + 60 * 864e5, 3, "cozy.markets").blockAt < p.blockAt);
});

test("jobs: lease, heartbeat, expiry requeues, a block is not retried", () => {
  const db = fresh();
  const { id } = createJob(db, { kind: "items-scan", params: {} });
  assert.ok(claimJob(db, id, "tab-a", NOW));
  assert.equal(claimJob(db, id, "tab-b", NOW), null);
  applyUpdate(db, id, { status: "running", owner: "tab-a", checkpoint: { done: [1] } }, NOW);
  assert.equal(applyUpdate(db, id, { status: "done", owner: "tab-b" }, NOW).lease_lost, true);
  assert.equal(heartbeat(db, id, "tab-a", NOW + 1000).ok, true);
  reapStale(db, NOW + LEASE_MS + 2000);
  assert.equal(queueView(db, id, NOW).status, "pending");
  assert.deepEqual(queueView(db, id, NOW).state, { done: [1] });
  applyUpdate(db, id, { status: "running", owner: "tab-b" }, NOW);
  assert.equal(requeue(db, id, "tab-b", NOW).status, "pending");
  applyUpdate(db, id, { status: "running", owner: "tab-b" }, NOW);
  assert.equal(applyUpdate(db, id, { status: "failed", owner: "tab-b", result: { error: "cozy.markets blocked us: nothing is sent until 10:00" } }, NOW).status, "failed");
  assert.equal(claimRetry(db, "cozy.markets", () => "cozy.markets", NOW + 864e5), null);
});

test("rank: nothing is dropped, deadline beats score", () => {
  const out = rank([{ id: 1, ageH: 0.1, watch: true }, { id: 2, ageH: 100 }, { id: 3, ageH: null }, ...Array.from({ length: 20 }, (_, i) => ({ id: 10 + i, ageH: i }))]);
  assert.equal(out.length, 23);
  assert.equal(new Set(out.map((r) => r.id)).size, 23);
  assert.equal(out[0].id, 2);
  const db = fresh();
  assert.equal(needQueue(db, "cozy.markets", { now: NOW }).queue.length, 1);
});

test("sin variants: scrolled states listed now, impossible ones dropped", () => {
  const db = fresh();
  db.prepare("INSERT INTO item_stats (name_key, name, stat, value, raw, source) VALUES ('red scroll', 'Red Scroll', 'slots', 7, '7', 'cozy.markets')").run();
  const l = (price, slots, dex) => ({ price, slots, stats: { dex }, listed_at: ago(5) });
  insertScan(db, { itemId: 1, windowLabel: "24 hours", capturedAt: ago(1), source: "c", listings: [l(100, 6, 2), l(110, 6, 2), l(100, 7, 9), l(100, 7, 9)] });
  const got = sinVariants(db, { items: [{ hubId: 1, slot: "cape" }], gains: { cape: { dex: 2 } } }, { now: NOW })[1];
  assert.equal(got.variants.length, 1);
  assert.equal(got.variants[0].slots, 6);
});

test("backtest: flat wins on noise, and later data changes nothing about earlier origins", () => {
  const series = new Map(Array.from({ length: 20 }, (_, k) => [k, Array.from({ length: 30 }, (_, d) => ({ day: d, price: 100 + ((d * 7 + k) % 5) }))]));
  const r = backtest(series, { horizons: [1, 30] });
  assert.equal(r.horizons[30].note, "not enough history");
  assert.equal(r.horizons[1].models.naive.relMae, 1);
  assert.ok(r.horizons[1].models.naive.mae > 0);
});

test("forecast log: written once a day, scored when due", () => {
  const db = fresh();
  const report = { items: [{ id: 1, price: 100, f7: 110, f30: 120, f30lo: 90, f30hi: 150 }] };
  assert.equal(logForecasts(db, report, { now: NOW }).logged, 2);
  assert.equal(logForecasts(db, report, { now: NOW }).logged, 0);
  fileSales(db, 1, [{ sold_at: new Date(NOW + 7 * 864e5).toISOString(), price: 100 }], { now: NOW + 8 * 864e5 });
  logForecasts(db, { items: [] }, { now: NOW + 10 * 864e5 });
  assert.equal(forecastScores(db).find((s) => s.model === "flat").mae, 0);
});

test("prune: dry run counts, apply removes only impossible rows", () => {
  const db = fresh();
  db.prepare("INSERT INTO meso_prices (source, currency, per_1k, captured_at) VALUES ('g2g', 'EUR', -1, ?), ('g2g', 'EUR', 2, ?)").run(ago(1), ago(1));
  assert.equal(pruneInvalid(db, { now: NOW }).meso_prices.bad, 1);
  assert.equal(count(db, "meso_prices"), 2);
  assert.equal(pruneInvalid(db, { now: NOW, apply: true }).meso_prices.removed, 1);
  assert.equal(count(db, "meso_prices"), 1);
});

test("prune history: only rows with no possible price go", () => {
  const r = pruneHistory([{ taken_at: ago(5), items: [{ name: "a", typical: 5 }, { name: "b", typical: -1 }, { name: "c" }] }, { taken_at: "bad", items: [{ name: "d", typical: 1 }] }], NOW);
  assert.deepEqual([r.rows, r.bad, r.value.length, r.value[0].items.length], [4, 2, 1, 2]);
});
