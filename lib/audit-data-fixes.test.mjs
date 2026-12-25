// Regression tests for the 2026-12-25 audit findings (data side). Temporary databases and folders only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb, latestScans, insertScan } from "./db.mjs";
import { scrubSecrets } from "./export.mjs";
import { vacuumCopy } from "./backup.mjs";
import { mesoDaily } from "./meso-source.mjs";
import { applyIdentity, planIdentity } from "./resolve-item.mjs";
import { relinkItem } from "./item-index.mjs";
import { syncCatalogCrates } from "./catalog-crates.mjs";
import { fileLooksAvailable } from "./direct-ingest.mjs";
import { setOverride } from "./availability.mjs";
import { createTokenStore } from "./ext-token.mjs";
import { applyUpdate, listQueue } from "./job-queue.mjs";
import { createIngest } from "./ingest-scan.mjs";
import { fileMesoWatchSold } from "./ingest-mesowatch.mjs";
import { auditLinks } from "./db-audit.mjs";
import { importGame, ensureGameTables } from "./game-import.mjs";
import { itemDays, portfolioValue } from "./nx-ledger.mjs";
import { tidyNeeded } from "./item-cleanup.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "audit-"));
const fresh = () => openDb(join(tmp(), "t.db"));
const item = (db, id, name, more = {}) => {
  db.prepare("INSERT INTO items (id, name, category, updated_at) VALUES (?, ?, 'Other', 'x')").run(id, name);
  for (const [k, v] of Object.entries(more)) db.prepare(`UPDATE items SET ${k} = ? WHERE id = ?`).run(v, id);
};
const scan = (db, id, at, price = 5) => insertScan(db, { itemId: id, windowLabel: "24 hours", capturedAt: at, listings: [{ price }] });

test("H1: the export keeps the training history and still drops secrets", () => {
  const dir = tmp(), file = join(dir, "s.db");
  const db = openDb(file);
  db.exec("CREATE TABLE ext_tokens (token TEXT); CREATE TABLE sessions (id TEXT); CREATE TABLE d (api_key TEXT, session_id INTEGER)");
  db.close();
  const removed = scrubSecrets(file);
  assert.ok(removed.includes("ext_tokens") && removed.includes("sessions") && removed.includes("d.api_key"), removed.join());
  assert.ok(!removed.some((r) => /mwatch|session_id/.test(r)), removed.join());
});

test("M1: a database without migration_backups still opens, and nothing runs after a failed migration", () => {
  const dir = tmp(), file = join(dir, "t.db");
  let db = openDb(file);
  db.exec("DROP TABLE migration_backups; DROP TABLE item_chart_series; DELETE FROM schema_migrations WHERE name = 'm27-item-chart-series'");
  db.close();
  db = openDb(file);
  assert.ok(db.prepare("SELECT 1 FROM schema_migrations WHERE name = 'm27-item-chart-series'").get());
  db.exec("DELETE FROM schema_migrations WHERE name IN ('m24-item-identity', 'm25-job-queue')");
  db.close();
  const other = join(tmp(), "t.db");
  writeFileSync(other, readFileSync(file));
  writeFileSync(join(other, "..", "backups"), "a file where the folder should be");
  db = openDb(other);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM schema_migrations WHERE name IN ('m24-item-identity', 'm25-job-queue')").get().n, 0);
  db.close();
});

test("M2: inflation reads both meso.watch source names, once per day", () => {
  const db = fresh(); item(db, 1, "Hat");
  const put = db.prepare("INSERT INTO daily_prices (item_id, day, source, median, captured_at) VALUES (1, ?, ?, ?, 'x')");
  put.run("2026-12-01", "mesowatch", 10); put.run("2026-12-02", "mesowatch", 11); put.run("2026-12-02", "meso.watch", 12);
  assert.deepEqual(mesoDaily(db).map((r) => r.m).sort(), [10, 12]);
  db.close();
});

test("M3: two relinks to one game id leave one resolved and one ambiguous", () => {
  const db = fresh(); item(db, 1, "A"); item(db, 2, "B");
  const plan = planIdentity(db, { relinks: { 1: { game_id: 1002000, reason: null }, 2: { game_id: 1002000, reason: null } } });
  applyIdentity(db, plan);
  assert.deepEqual(db.prepare("SELECT state FROM item_canon ORDER BY item_id").all().map((r) => r.state), ["resolved", "ambiguous"]);
  db.close();
});

test("M4: shared-name stats follow a relinked item", () => {
  const db = fresh(); item(db, 1, "Vest"); item(db, 3, "Vest");
  db.prepare("INSERT INTO item_stats (name_key, name, stat, source, captured_at) VALUES ('vest#1', 'Vest', 'str', 's', 'x')").run();
  relinkItem(db, 1, 2);
  assert.equal(db.prepare("SELECT name_key FROM item_stats").get().name_key, "vest#2");
  db.close();
});

test("M5 and M6: day-only dates, a missing end and a crate of another year", () => {
  const dir = tmp(); mkdirSync(join(dir, "cash-portfolio-market")); mkdirSync(join(dir, "reference"));
  const cat = join(dir, "cash-portfolio-market", "catalog.json");
  writeFileSync(cat, JSON.stringify({ crates: [{ id: "old", name: "Aurora Crate", window: "Saturday, January 16 8:00 AM" }], items: [] }));
  writeFileSync(join(dir, "reference", "crate-index.json"), JSON.stringify({ crates: [
    { crate: "Aurora Crate", start: "2027-01-16T08:00Z", end: null, items: [{ name: "Hat" }] },
    { crate: "New Crate", start: "2027-02-03T00:00Z~", end: null, items: [{ name: "Cap" }] },
  ] }));
  const db = fresh(); const out = syncCatalogCrates(db, dir);
  assert.deepEqual(out.added, ["New Crate 2027-02-03"]);
  const w = JSON.parse(readFileSync(cat, "utf8")).crates[1].window;
  assert.ok(!/NaN|undefined/.test(w), w);
  db.close();
});

test("M7: a post without signature rows keeps the stored signature list", () => {
  const dir = tmp(), f = join(dir, "reference", "looks-available.json");
  fileLooksAvailable(dir, { rows: [{ kind: "hair", gender: "male", name: "Sig", source: "signature", period: 1 }] });
  fileLooksAvailable(dir, { rows: [{ kind: "hair", gender: "male", name: "Myst", source: "mystery", period: 2 }] });
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).rows.map((r) => r.name).sort(), ["Myst", "Sig"]);
});

test("M8: a leftover part file does not stop a snapshot and none is left behind", () => {
  const dir = tmp(), db = fresh(), file = join(dir, "auto-20260101-000000.db");
  writeFileSync(file + ".part", "half");
  vacuumCopy(db, file, { log: () => {} });
  assert.deepEqual(readdirSync(dir), ["auto-20260101-000000.db"]);
  db.close();
});

test("M10: a tidy database needs no cleanup copy", () => {
  const db = fresh(); item(db, 1, "Hat");
  assert.equal(tidyNeeded(db), false);
  item(db, 2, "Tier List");
  assert.equal(tidyNeeded(db), true);
  db.close();
});

test("M12: a corrupt owner file is never overwritten", () => {
  const dir = tmp(); mkdirSync(join(dir, "knowledge"));
  const f = join(dir, "knowledge", "availability.json"); writeFileSync(f, "{broken");
  assert.throws(() => setOverride(dir, 1, true));
  assert.equal(readFileSync(f, "utf8"), "{broken");
  const tok = join(dir, "ext-tokens.json"); writeFileSync(tok, "{broken");
  assert.ok(createTokenStore(tok).enrol("device-12345678").error);
  assert.equal(readFileSync(tok, "utf8"), "{broken");
  mkdirSync(join(dir, "reference")); const looks = join(dir, "reference", "looks-available.json"); writeFileSync(looks, "{broken");
  assert.equal(fileLooksAvailable(dir, { rows: [{ name: "x" }] }).ok, false);
  assert.equal(readFileSync(looks, "utf8"), "{broken");
});

test("M13: a running job with no report for too long is failed", () => {
  const db = fresh(), t0 = Date.parse("2026-12-01T00:00:00Z");
  db.prepare("INSERT INTO jobs (id, kind, params_json, status, created_at) VALUES ('a', 'k', '{}', 'pending', ?)").run(new Date(t0).toISOString());
  applyUpdate(db, "a", { status: "running" }, t0);
  assert.equal(listQueue(db, { now: t0 + 60e3 })[0].status, "running");
  const v = listQueue(db, { now: t0 + 3600e3 })[0];
  assert.equal(v.status, "failed"); assert.equal(v.can_retry, true);
  db.close();
});

test("M14, L1, L4: latest scans are by time, paged, and carry no file path", () => {
  const db = fresh(); item(db, 1, "A"); item(db, 2, "B");
  scan(db, 1, "2026-12-02T00:00:00Z", 7); scan(db, 1, "2026-12-01T00:00:00Z", 9); scan(db, 2, "2026-12-01T00:00:00Z");
  assert.equal(latestScans(db)[0].listings[0].price, 7);
  const page = latestScans(db, { limit: 1, offset: 1 });
  assert.equal(page.length, 1); assert.equal(page[0].name, "B"); assert.ok(!("raw_file" in page[0]));
  db.close();
});

test("M11, L2: a failed database write is reported, and the stored time parses", async () => {
  const dir = tmp(), db = fresh(); item(db, 1, "A");
  const answers = [];
  const make = (price, captured_at) => createIngest({ db, DATA: join(dir, "data"), MSCLASSIC: dir, send: (q, r, status, body) => answers.push({ status, body }), readBody: async () => JSON.stringify({ format: "msclassic-market-v3", captured_at, items: [{ item_id: 1, item_name: "A", listings: [{ price }] }] }) });
  await make(5).ingest({}, {});
  assert.ok(Number.isFinite(Date.parse(db.prepare("SELECT captured_at FROM scans").get().captured_at)));
  db.exec("CREATE TRIGGER boom BEFORE INSERT ON listings BEGIN SELECT RAISE(ABORT, 'boom'); END");
  await make(7).ingest({}, {});
  assert.equal(answers[1].status, 500); assert.deepEqual(answers[1].body.failed, [1]);
  db.close();
});

test("L3: a sale needs a readable time and is stored as ISO", () => {
  const db = fresh(); item(db, 1, "A", { game_id: 1002000 });
  fileMesoWatchSold(db, "basil:1002000", [{ time: "soon", price: 5 }, { time: "2026-12-01 10:00:00Z", price: 6 }]);
  assert.deepEqual(db.prepare("SELECT sold_at FROM sales").all().map((r) => r.sold_at), ["2026-12-01T10:00:00.000Z"]);
  db.close();
});

test("L6: the link audit looks at every table with an item_id", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, game_id INTEGER, meowdb_id INTEGER); CREATE TABLE shop_stock (item_id INTEGER); INSERT INTO shop_stock VALUES (9)");
  assert.equal(auditLinks(db).orphans.shop_stock, 1);
});

test("L7: a new importer version rebuilds the derived tables", () => {
  const db = fresh(), dir = tmp();
  db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT NOT NULL)");
  db.exec("CREATE TABLE game_meta (id INTEGER PRIMARY KEY, client_version TEXT, extracted_at TEXT, method TEXT, counts_json TEXT, problems_json TEXT, notes_json TEXT, source_mtime INTEGER, imported_at TEXT)");
  writeFileSync(join(dir, "items.json"), JSON.stringify([{ id: 1, name: "Hat" }]));
  importGame(db, dir);
  ensureGameTables(db);
  assert.equal(db.prepare("SELECT name, kind FROM game_items").get().name, "Hat");
  db.close();
});

test("L10: the newest days are kept past 400", () => {
  const db = fresh(); item(db, 1, "A", { category: "Cash" });
  const put = db.prepare("INSERT INTO nx_ledger_days (item_id, day, price, source, captured_at) VALUES (1, ?, 1, 's', 'x')");
  for (let i = 0; i < 450; i++) put.run(new Date(Date.UTC(2026, 9, 6) + i * 86400e3).toISOString().slice(0, 10));
  const days = itemDays(db, 1);
  assert.equal(days.length, 400); assert.equal(days.at(-1).day, "2027-12-29"); assert.ok(days[0].day < days[1].day);
  assert.equal(portfolioValue(db, [{ name: "A", qty: 1 }]).last, "2027-12-29");
  assert.ok(existsSync(tmp()));
  db.close();
});
