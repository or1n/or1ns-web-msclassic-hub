import { cols } from "./fields.mjs";
// The MSClassic central database (SQLite, built into Node 26; no install). One file: data/msclassic.db.
// Raw files stay in data/ as the archive; this database is the index every app and the extension queries.
// Schema versions are kept in PRAGMA user_version; each migration runs once, in a transaction.
import { txBegin, txCommit, txRollback } from "./sql.mjs";
import { stdStat } from "./stat-names.mjs";
import { Database } from "node:sqlite";
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Node prints a warning for the (stable enough) sqlite module; keep the console quiet for it.
const origEmit = process.emit;
process.emit = function (name, data, ...rest) {
  if (name === "warning" && data && /SQLite/.test(String(data.message))) return false;
  return origEmit.call(this, name, data, ...rest);
};

export const MIGRATIONS = [
  // 1: core tables
  `
  CREATE TABLE items (
    id            INTEGER PRIMARY KEY,
    name          TEXT NOT NULL,
    category      TEXT NOT NULL DEFAULT 'Other',
    subtype       TEXT,
    crate         TEXT,
    usual         INTEGER,
    favorite      INTEGER NOT NULL DEFAULT 0,
    source        TEXT,
    last_scanned  TEXT,
    lowest        INTEGER,
    listings      INTEGER,
    updated_at    TEXT NOT NULL
  );
  CREATE TABLE item_facts (
    item_id     INTEGER NOT NULL REFERENCES items(id),
    key         TEXT NOT NULL,
    value       TEXT,
    note        TEXT,
    source      TEXT,
    captured_at TEXT,
    PRIMARY KEY (item_id, key)
  );
  CREATE TABLE scans (
    id             INTEGER PRIMARY KEY,
    item_id        INTEGER NOT NULL REFERENCES items(id),
    window_label   TEXT NOT NULL,
    window_seconds INTEGER,
    captured_at    TEXT NOT NULL,
    source         TEXT,
    raw_file       TEXT,
    listing_count  INTEGER NOT NULL,
    filter_json    TEXT
  );
  CREATE INDEX scans_item_time ON scans(item_id, captured_at);
  CREATE TABLE listings (
    id          INTEGER PRIMARY KEY,
    scan_id     INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
    item_id     INTEGER NOT NULL REFERENCES items(id),
    price       INTEGER NOT NULL,
    qty         INTEGER,
    slots       INTEGER,
    max_slots   INTEGER,
    stats_json  TEXT,
    sold        INTEGER,
    confirmed   INTEGER,
    listed_at   TEXT
  );
  CREATE INDEX listings_scan ON listings(scan_id);
  CREATE INDEX listings_item_price ON listings(item_id, price);
  CREATE TABLE cards (
    item_id           INTEGER PRIMARY KEY,
    name              TEXT,
    json              TEXT NOT NULL,
    source_url        TEXT,
    captured_at       TEXT,
    permission_status TEXT
  );
  CREATE TABLE rules (
    id          TEXT PRIMARY KEY,
    json        TEXT NOT NULL,
    enabled     INTEGER NOT NULL DEFAULT 1,
    updated_at  TEXT NOT NULL
  );
  CREATE TABLE sources (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    url         TEXT NOT NULL,
    robots      TEXT,
    terms       TEXT,
    access      TEXT,
    notes       TEXT,
    checked_at  TEXT
  );
  CREATE TABLE captures (
    id          INTEGER PRIMARY KEY,
    site        TEXT NOT NULL,
    url         TEXT,
    title       TEXT,
    reason      TEXT,
    path        TEXT NOT NULL,
    net_calls   INTEGER,
    captured_at TEXT NOT NULL
  );
  `,
  // 2: price points (list pages), jobs (apps ask the extension for new data), item stats (cards, workbook), icons
  `
  ALTER TABLE items ADD COLUMN site_category TEXT;
  ALTER TABLE items ADD COLUMN site_sub TEXT;
  ALTER TABLE items ADD COLUMN icon_url TEXT;
  ALTER TABLE items ADD COLUMN icon_source TEXT;
  ALTER TABLE items ADD COLUMN level INTEGER;
  ALTER TABLE items ADD COLUMN game_id INTEGER;
  ALTER TABLE items ADD COLUMN meowdb_id INTEGER;
  CREATE TABLE price_points (
    id           INTEGER PRIMARY KEY,
    item_id      INTEGER NOT NULL REFERENCES items(id),
    source       TEXT NOT NULL,
    usual        INTEGER,
    listed       INTEGER,
    sold         INTEGER,
    trend_pct    REAL,
    last_seen    TEXT,
    captured_at  TEXT NOT NULL,
    context_json TEXT,
    job_id       TEXT
  );
  CREATE INDEX price_points_item ON price_points(item_id, source, captured_at);
  CREATE TABLE jobs (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,
    params_json TEXT,
    status      TEXT NOT NULL,
    progress    TEXT,
    created_by  TEXT,
    return_url  TEXT,
    created_at  TEXT NOT NULL,
    started_at  TEXT,
    finished_at TEXT,
    result_json TEXT
  );
  CREATE TABLE item_stats (
    name_key    TEXT NOT NULL,
    name        TEXT NOT NULL,
    stat        TEXT NOT NULL,
    value       REAL,
    raw         TEXT,
    source      TEXT NOT NULL,
    status      TEXT,
    captured_at TEXT,
    PRIMARY KEY (name_key, stat, source)
  );
  `,
  // 3: settings that follow you across apps (theme, menu position, cursor size)
  `
  CREATE TABLE prefs (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // 4: more listing details from the site (stock, price vs usual, channel, room)
  `
  ALTER TABLE listings ADD COLUMN stock INTEGER;
  ALTER TABLE listings ADD COLUMN vs_fm REAL;
  ALTER TABLE listings ADD COLUMN channel INTEGER;
  ALTER TABLE listings ADD COLUMN room INTEGER;
  CREATE INDEX listings_item_time ON listings(item_id, listed_at);
  `,
  // v5: ids from other sites (game ids), kept per source so one item can carry every id; later sold history per day.
  `
  CREATE TABLE external_ids (
    source      TEXT NOT NULL,
    ext_id      TEXT NOT NULL,
    name        TEXT,
    category    TEXT,
    meta_json   TEXT,
    captured_at TEXT NOT NULL,
    PRIMARY KEY (source, ext_id)
  );
  CREATE INDEX external_ids_name ON external_ids(name);
  CREATE TABLE sold_points (
    id          INTEGER PRIMARY KEY,
    item_id     INTEGER NOT NULL REFERENCES items(id),
    source      TEXT NOT NULL,
    day         TEXT NOT NULL,
    price_avg   REAL, price_min INTEGER, price_max INTEGER, sold_count INTEGER,
    captured_at TEXT NOT NULL,
    UNIQUE (item_id, source, day)
  );
  `,
  // v6: every time a site answered 429 (too many requests), so slow-downs are visible
  `
  CREATE TABLE rate_limits (id INTEGER PRIMARY KEY, host TEXT NOT NULL, path TEXT, wait_ms INTEGER, at TEXT NOT NULL);
  `,
  // v7: which job can wear an item (the list it appeared in on the site: Thief list = thief, Any list = every job)
  `
  ALTER TABLE items ADD COLUMN job TEXT;
  UPDATE items SET job = (SELECT json_extract(p.context_json, '$.job') FROM price_points p WHERE p.item_id = items.id AND json_extract(p.context_json, '$.job') IS NOT NULL ORDER BY p.id DESC LIMIT 1);
  `,
  // v8: real-money price of 1000 mesos (g2g.com)
  `
  CREATE TABLE meso_prices (id INTEGER PRIMARY KEY, source TEXT NOT NULL, server TEXT, currency TEXT NOT NULL, per_1k REAL NOT NULL, sort TEXT, url TEXT, captured_at TEXT NOT NULL);
  `,
  // v9: who sells (shop name, title, map), the price before, and listings you marked unavailable
  `
  ALTER TABLE listings ADD COLUMN shop TEXT;
  ALTER TABLE listings ADD COLUMN shop_title TEXT;
  ALTER TABLE listings ADD COLUMN map_name TEXT;
  ALTER TABLE listings ADD COLUMN was INTEGER;
  CREATE TABLE listing_flags (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, sig TEXT NOT NULL, price INTEGER, reason TEXT, detail_json TEXT, flagged_at TEXT NOT NULL, UNIQUE (item_id, sig));
  `,
  // v10: repair categories: the sub-category from the item page ("Gloves · Lv 40 · Thief") decides, not a name guess (Dark Cleave was filed under Claw)
  `
  UPDATE items SET site_sub = substr(site_category, 1, instr(site_category, ' · ') - 1) WHERE site_sub IS NULL AND site_category LIKE '% · %';
  UPDATE items SET category = site_sub WHERE site_sub IN ('Claw','Gloves','Cape','Earring','Hat','Top','Bottom','Overall','Shoes') AND category != site_sub;
  `,
  // v11: every sale seen on the market (who sold, which shop, channel, room, price, when) and a daily market snapshot per item, so each item has a history
  `
  CREATE TABLE sales (
    id          INTEGER PRIMARY KEY,
    item_id     INTEGER NOT NULL,
    sold_at     TEXT NOT NULL,
    price       INTEGER NOT NULL,
    qty         INTEGER,
    shop        TEXT, shop_title TEXT, channel INTEGER, room INTEGER, map_name TEXT,
    stats_json  TEXT,
    captured_at TEXT NOT NULL,
    sig         TEXT NOT NULL,
    UNIQUE (item_id, sig)
  );
  CREATE INDEX sales_item_time ON sales(item_id, sold_at);
  CREATE TABLE market_snapshots (
    id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, captured_at TEXT NOT NULL, source TEXT,
    listed INTEGER, low INTEGER, p25 INTEGER, median INTEGER, high INTEGER, last_price INTEGER,
    sold INTEGER, sold_median INTEGER, last_sold INTEGER, day_listed INTEGER, day_listed_avg REAL, day_sold INTEGER, day_sold_avg REAL, day_volume REAL
  );
  CREATE INDEX snapshots_item_time ON market_snapshots(item_id, captured_at);
  `,
  // v12: price per day from meowdb's "Price over time" chart (daily median, typical range, how many prices), and the dated notes under it (patches, bans, events ...)
  `
  CREATE TABLE daily_prices (
    item_id INTEGER NOT NULL, day TEXT NOT NULL, source TEXT NOT NULL,
    median INTEGER, low INTEGER, high INTEGER, n INTEGER, captured_at TEXT NOT NULL,
    PRIMARY KEY (item_id, day, source)
  );
  CREATE TABLE market_notes (
    source TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, when_text TEXT NOT NULL, text TEXT, url TEXT, captured_at TEXT NOT NULL,
    PRIMARY KEY (source, kind, when_text, text)
  );
  `,
];
// Migration m13: items are looked up by meowdb id, game id and name (extension writes, cards, icons); idempotent statements.
// Since G10 it runs once like every migration. New schema changes are NEW entries in ALL_MIGRATIONS below; never edit an applied one.
const ENSURE_SQL = `
  CREATE INDEX IF NOT EXISTS items_meowdb ON items(meowdb_id) WHERE meowdb_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS items_game ON items(game_id) WHERE game_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS items_name_lower ON items(LOWER(name));
  -- an item id that was merged into another (lib/item-index.mjs relinkItem): later writes for the old id go to the new one
  CREATE TABLE IF NOT EXISTS item_merges (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL, merged_at TEXT NOT NULL);
`;

/** Every migration by name. m01..m12 are the numbered list above; later ones are appended here and never edited. */
export const ALL_MIGRATIONS = [
  ...MIGRATIONS.map((sql, i) => ({ name: `m${String(i + 1).padStart(2, "0")}`, sql })),
  { name: "m13-item-indexes-and-merges", sql: ENSURE_SQL },
  // m14 (D1): the notable stats of every listing and sale as rows, with the item's clean value and range from the game files (lib/listing-stats.mjs fills it)
  { name: "m14-listing-stats", sql: `
    CREATE TABLE IF NOT EXISTS listing_stats (
      source TEXT NOT NULL, ref_id INTEGER NOT NULL, item_id INTEGER NOT NULL, stat TEXT NOT NULL, value REAL NOT NULL,
      base REAL, lo REAL, hi REAL, PRIMARY KEY (source, ref_id, stat)
    );
    CREATE INDEX IF NOT EXISTS listing_stats_item_stat ON listing_stats(item_id, stat, value);
    CREATE TABLE IF NOT EXISTS listing_stats_mark (source TEXT PRIMARY KEY, last_id INTEGER NOT NULL);
  ` },   // was run on every start; idempotent, so safe on databases that already have it
  // m15: the market summary of an item as meowdb shows it (usual price, how many checks, 24 h / 7 day medians); filed by /api/meowdb/api-capture, read by the item page
  { name: "m15-meowdb-market", sql: `
    CREATE TABLE IF NOT EXISTS meowdb_market (
      item_id INTEGER NOT NULL, condition TEXT NOT NULL, usual INTEGER, price_checks INTEGER, sold_checks INTEGER, finished_trades INTEGER,
      cheapest_sell INTEGER, best_buy INTEGER, for_sale INTEGER, newest_price_at TEXT, last24h_json TEXT, last7d_json TEXT, outliers_json TEXT,
      captured_at TEXT NOT NULL, PRIMARY KEY (item_id, condition)
    );
  ` },
  // m16: the latest meso.watch per-world list row of an item (filed by /api/mesowatch/list); its history goes to daily_prices (source "mesowatch")
  { name: "m16-mesowatch-market", sql: `
    CREATE TABLE IF NOT EXISTS mesowatch_market (
      item_id INTEGER NOT NULL, world TEXT NOT NULL, ref TEXT, name TEXT, category TEXT, price INTEGER, p25 INTEGER, p75 INTEGER, low INTEGER, high INTEGER,
      trend REAL, sold INTEGER, ask_median INTEGER, asks INTEGER, sell_through REAL, last_sold TEXT, listing_shops INTEGER, low_data INTEGER NOT NULL DEFAULT 0,
      history_json TEXT, captured_at TEXT NOT NULL, PRIMARY KEY (item_id, world)
    );
  ` },
  // m17: the kerning.gg megaphone feed, one row per shout (filed by /api/megaphone/feed), de-duplicated on world, name, seller, price and time
  { name: "m17-megaphone-feed", sql: `
    CREATE TABLE IF NOT EXISTS megaphone_feed (
      id INTEGER PRIMARY KEY, world TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, item_id INTEGER, scroll_level INTEGER, stat_line TEXT,
      side TEXT NOT NULL, price INTEGER NOT NULL, vs_recent REAL, seller TEXT NOT NULL, shouted_at TEXT NOT NULL, captured_at TEXT NOT NULL,
      UNIQUE (world, name, seller, price, shouted_at)
    );
    CREATE INDEX IF NOT EXISTS megaphone_feed_item_time ON megaphone_feed(item_id, shouted_at);
  ` },
  // m18: a price point is one item from one source at one read time WITH one set of values, so posting the same read twice (a retry, two tabs) cannot add a second row.
  // Only EXACT duplicates (every value column equal, NULLs equal to NULLs) are collapsed (the lowest rowid, the first one saved, stays): two rows that share the key but differ in a value are both real data and both stay.
  { name: "m18-price-points-unique", sql: `
    DELETE FROM price_points WHERE rowid NOT IN (SELECT MIN(rowid) FROM price_points GROUP BY source, item_id, captured_at, IFNULL(usual, -1), IFNULL(listed, -1), IFNULL(sold, -1), IFNULL(trend_pct, -1e308), IFNULL(last_seen, ''));
    CREATE UNIQUE INDEX IF NOT EXISTS price_points_values_unique ON price_points(source, item_id, captured_at, IFNULL(usual, -1), IFNULL(listed, -1), IFNULL(sold, -1), IFNULL(trend_pct, -1e308), IFNULL(last_seen, ''));
  ` },
  // m19: databases that already ran the first m18 have the narrower key price_points_unique (source, item_id, captured_at), which would drop a distinct reading: replace it. Nothing is deleted.
  { name: "m19-price-points-values-key", sql: `
    DROP INDEX IF EXISTS price_points_unique;
    CREATE UNIQUE INDEX IF NOT EXISTS price_points_values_unique ON price_points(source, item_id, captured_at, IFNULL(usual, -1), IFNULL(listed, -1), IFNULL(sold, -1), IFNULL(trend_pct, -1e308), IFNULL(last_seen, ''));
  ` },
  // m20: per-source poll state (validators, next allowed poll, change rate); the extension asks it WHEN to poll a source, never WHAT it reads
  { name: "m20-source-state", sql: `
    CREATE TABLE IF NOT EXISTS source_state (
      source TEXT PRIMARY KEY, etag TEXT, last_modified TEXT, next_ok_at TEXT, last_changed_at TEXT, last_checked_at TEXT,
      checks INTEGER, changes INTEGER, interval_s INTEGER
    );
  ` },
  // m22: Maple Watch, seconds spent on each map per profile and day (the page adds what its clock counted)
  { name: "m22-watch-map-time", sql: `
    CREATE TABLE IF NOT EXISTS watch_map_time (
      profile TEXT NOT NULL, map_id INTEGER NOT NULL, day TEXT NOT NULL, seconds INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (profile, map_id, day)
    ) WITHOUT ROWID;
  ` },
];

/** SQLite up to 3.51.2 has a rare WAL-reset bug that can corrupt a WAL database written by two connections (fixed in 3.51.3). */
export const MIN_SQLITE = "3.51.3";
/** True when version a ("3.54.1") is at least version b. */
export const versionAtLeast = (a, b) => {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return true;
};

export function openDb(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  const engine = db.prepare("SELECT sqlite_version() AS v").get().v;
  if (!versionAtLeast(engine, MIN_SQLITE)) { db.close(); throw new Error(`SQLite ${engine} is too old (needs ${MIN_SQLITE} or newer: WAL-reset bug). Update Node (${process.version}).`); }
  console.log(`[db] SQLite ${engine} on Node ${process.version}`);
  applyPragmas(db);
  const version = Number(db.prepare("PRAGMA user_version").get().user_version);
  // G10: one mechanism. Every change is a NAMED migration recorded in schema_migrations, so the stored number can no longer hide a new one.
  // A database made before this table existed was numbered by user_version: it has already done that many of the old list (m01, m02, ...).
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const done = new Set(db.prepare("SELECT name FROM schema_migrations").all().map((r) => String(r.name)));
  const stamp = db.prepare("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)");
  let ran = 0;
  if (done.size === 0 && version > 0) {
    for (const m of ALL_MIGRATIONS.slice(0, Math.min(version, MIGRATIONS.length))) { stamp.run(m.name, new Date().toISOString()); done.add(m.name); }
  }
  for (const m of ALL_MIGRATIONS) {
    if (done.has(m.name)) continue;
    txBegin(db);
    try { db.exec(m.sql); stamp.run(m.name, new Date().toISOString()); txCommit(db); ran++; } catch (err) { txRollback(db); throw err; }
  }
  db.exec(`PRAGMA user_version = ${Math.max(version, ALL_MIGRATIONS.length)}`);   // kept for tools that read it; the table above is the truth
  if (ran) db.exec("PRAGMA optimize");
  const daily = setInterval(() => { try { db.exec("PRAGMA optimize"); } catch { /* closed */ } }, 24 * 3600 * 1000);
  daily.unref?.();
  return db;
}

/** Every msclassic.db under root other than `keep` (A3). Skips node_modules, .git and backups; at most 6 folders deep. */
export function strayDatabases(root, keep) {
  const out = [], skip = new Set(["node_modules", ".git", "backups", "vendor"]);
  const walk = (d, depth) => {
    let names; try { names = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name) && depth < 6) walk(p, depth + 1); }
      else if (e.name === "msclassic.db" && resolve(p).toLowerCase() !== resolve(keep).toLowerCase()) out.push(p);
    }
  };
  walk(root, 0);
  return out;
}

/** Settings every connection gets (A2). */
export const PRAGMAS = {
  journal_mode: "WAL", synchronous: "FULL", busy_timeout: 5000, foreign_keys: "ON", trusted_schema: "OFF", temp_store: "MEMORY",
  // read speed: a 64 MB page cache, up to 256 MB of the file read through memory mapping, and a WAL file that shrinks back to 64 MB after a checkpoint
  cache_size: -65536, mmap_size: 268435456, journal_size_limit: 67108864,
};
export function applyPragmas(db) {
  for (const [k, v] of Object.entries(PRAGMAS)) db.exec(`PRAGMA ${k} = ${v}`);
  return db;
}

const now = () => new Date().toISOString();

export const nameKey = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
import { isJunkName, gameNameSet, inGameFiles } from "./item-cleanup.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";
import { noteRefused } from "./game-watch.mjs";
const isPlaceholder = (n) => !n || /^(item \d+|meowdb|cozy market.*)$/i.test(String(n).trim());

// Insert or update items (catalogue). Placeholder names never replace real ones; known values are kept
// when the new data does not have them.
/** The id an item lives under now: an id that was merged into another follows item_merges (a few hops at most). */
export function canonicalId(db, id) {
  let cur = Number(id);
  try { for (let i = 0; i < 5; i++) { if (db.prepare("SELECT 1 FROM items WHERE id = ?").get(cur)) return cur; const m = db.prepare("SELECT new_id FROM item_merges WHERE old_id = ?").get(cur); if (!m) return cur; cur = m.new_id; } } catch { /* no merges table yet */ }
  return cur;
}
/** The hub item an incoming id means, or null when the hub has none: the id itself, the item it was merged into (item_merges),
 *  or the item that holds it as a cozy.markets id (item_ids). Every ingest path uses this, so an unknown or merged id never fails a write. */
export function knownItemId(db, id) {
  const n = Number(id); if (!Number.isInteger(n) || n <= 0) return null;
  const c = canonicalId(db, n);
  if (db.prepare("SELECT 1 FROM items WHERE id = ?").get(c)) return c;
  try { const r = db.prepare("SELECT item_id FROM item_ids WHERE site IN ('cozy', 'cozy.markets') AND site_id = ? LIMIT 1").get(String(n)); if (r && db.prepare("SELECT 1 FROM items WHERE id = ?").get(r.item_id)) return r.item_id; } catch { /* no item_ids table yet */ }
  return null;
}
/** Rows skipped because their item is unknown, per ingest path (shown on /api/game/health). */
export const ingestSkips = {};
export const skipUnknown = (path, n = 1) => { ingestSkips[path] = (ingestSkips[path] || 0) + n; console.warn(`[ingest] ${path}: ${n} row(s) skipped, unknown item`); };
export function upsertItems(db, items) {
  const find = db.prepare(`SELECT ${cols("items")} FROM items WHERE id = ?`);
  const insert = db.prepare(`INSERT INTO items (id, name, category, subtype, crate, usual, favorite, source, last_scanned, lowest, listings, site_category, site_sub, icon_url, icon_source, level, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const update = db.prepare(`UPDATE items SET name=?, category=?, subtype=?, crate=?, usual=?, favorite=?, source=?, last_scanned=?, lowest=?, listings=?, site_category=?, site_sub=?, icon_url=?, icon_source=?, level=?, updated_at=? WHERE id=?`);
  const gnames = gameNameSet(db);   // null until the game files are loaded
  txBegin(db);
  try {
    for (const it of items) {
      const id = canonicalId(db, Number(it.id));   // an id merged into another item writes to that item (one record per item)
      if (!Number.isInteger(id) || id <= 0) continue;
      const old = find.get(id);
      if (!old && isJunkName(it.name)) continue;   // a menu word or a number a page scan took for an item is never stored
      if (!old && !inGameFiles(gnames, it)) { ingestSkips["items-not-in-game-files"] = (ingestSkips["items-not-in-game-files"] || 0) + 1; noteRefused(it); continue; }   // not an item of the game: never created again
      if (!old) {
        insert.run(id, it.name || `Item ${id}`, it.category || "Other", it.subtype ?? null, it.crate ?? null, it.usual ?? null, it.favorite ? 1 : 0, it.source ?? null, it.last_scanned ?? null, it.lowest ?? null, it.listings ?? null, it.site_category ?? null, it.site_sub ?? null, it.icon_url ?? null, it.icon_source ?? null, it.level ?? null, now());
      } else {
        const newer = !old.last_scanned || (it.last_scanned && Date.parse(it.last_scanned) >= Date.parse(old.last_scanned));
        // A category the user or the site gave is kept over the guessed "Other".
        const category = it.category && (it.category !== "Other" || !old.category || old.category === "Other") ? it.category : old.category;
        update.run(
          isPlaceholder(it.name) ? old.name : it.name,
          category,
          it.subtype ?? old.subtype,
          it.crate ?? old.crate,
          it.usual ?? old.usual,
          typeof it.favorite === "boolean" ? (it.favorite ? 1 : 0) : old.favorite,
          it.source ?? old.source,
          newer ? (it.last_scanned ?? old.last_scanned) : old.last_scanned,
          newer ? (it.lowest ?? old.lowest) : old.lowest,
          newer ? (it.listings ?? old.listings) : old.listings,
          it.site_category ?? old.site_category,
          it.site_sub ?? old.site_sub,
          it.icon_url ?? old.icon_url,
          it.icon_source ?? old.icon_source,
          it.level ?? old.level,
          now(),
          id,
        );
      }
    }
    txCommit(db);
  } catch (err) {
    txRollback(db);
    throw err;
  }
}

// Store one scan (one item, one window) with all its listings. Returns the scan id.
export function insertScan(db, { itemId: rawId, windowLabel, windowSeconds, capturedAt, source, rawFile, filter, listings }) {
  const itemId = knownItemId(db, rawId);
  if (itemId == null) { skipUnknown("scans", 1 + (listings?.length || 0)); return null; }
  txBegin(db);
  try {
    const r = db.prepare(`INSERT INTO scans (item_id, window_label, window_seconds, captured_at, source, raw_file, listing_count, filter_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(itemId, windowLabel, windowSeconds ?? null, capturedAt, source ?? null, rawFile ?? null, listings.length, filter ? JSON.stringify(filter) : null);
    const scanId = Number(r.lastInsertRowid);
    const ins = db.prepare(`INSERT INTO listings (scan_id, item_id, price, qty, slots, max_slots, stats_json, sold, confirmed, listed_at, stock, vs_fm, channel, room, shop, shop_title, map_name, was)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const l of listings) {
      ins.run(scanId, itemId, Math.round(Number(l.price)), l.qty ?? 1, l.slots ?? null, l.max_slots ?? null,
        l.stats ? JSON.stringify(l.stats) : null, l.sold ? 1 : 0, l.confirmed ? 1 : 0, l.listed_at ?? null, l.stock ?? null, l.vs_fm ?? null, l.channel ?? null, l.room ?? null, l.shop ?? null, l.shop_title ?? null, l.map_name ?? null, l.was ?? null);
    }
    txCommit(db);
    return scanId;
  } catch (err) {
    txRollback(db);
    throw err;
  }
}

// Latest scan per item, with its listings parsed. Used by the planner, alerts and the market page.
export function latestScans(db) {
  const rows = db.prepare(`
    SELECT s.id AS scan_id, s.item_id, s.captured_at, s.window_label, s.raw_file, i.name, i.category, i.usual
    FROM scans s
    JOIN items i ON i.id = s.item_id
    WHERE s.id IN (SELECT MAX(id) FROM scans GROUP BY item_id)
    ORDER BY i.name`).all();
  const lst = db.prepare(`SELECT l.price, l.qty, l.slots, l.max_slots, l.stats_json, l.sold, l.confirmed, l.listed_at, l.stock, l.vs_fm, l.channel, l.room FROM listings l WHERE l.scan_id = ? AND ${notFlaggedSql("l")} ORDER BY l.price`);
  return rows.map((r) => ({
    ...r,
    listings: lst.all(r.scan_id).map((l) => ({ price: l.price, qty: l.qty, slots: l.slots, max_slots: l.max_slots, sold: !!l.sold, confirmed: !!l.confirmed, listed_at: l.listed_at, stock: l.stock, vs_fm: l.vs_fm, channel: l.channel, room: l.room, stats: l.stats_json ? JSON.parse(l.stats_json) : {} })),
  }));
}

export function listItems(db) {
  return db.prepare(`SELECT ${cols("items")} FROM items ORDER BY id`).all();
}

export function itemsSummary(db) {
  return db.prepare(`SELECT COUNT(*) AS items,
      (SELECT COUNT(*) FROM scans) AS scans,
      (SELECT COUNT(*) FROM listings) AS listings,
      (SELECT COUNT(*) FROM cards) AS cards,
      (SELECT COUNT(*) FROM captures) AS captures FROM items`).get();
}

// ---- price points: one row per item per list read (usual price, listed, sold, trend, last seen) ----
/** How many price_points rows are exact copies of an earlier one (same source, item, time AND every value). Read-only: nothing is deleted. */
export function countExactPricePointDuplicates(db) {
  return Number(db.prepare(`SELECT COALESCE(SUM(n - 1), 0) AS dup FROM (SELECT COUNT(*) AS n FROM price_points GROUP BY source, item_id, captured_at, IFNULL(usual, -1), IFNULL(listed, -1), IFNULL(sold, -1), IFNULL(trend_pct, -1e308), IFNULL(last_seen, '') HAVING COUNT(*) > 1)`).get().dup);
}
export function insertPricePoints(db, { source, capturedAt, context, jobId, points }) {
  const ins = db.prepare(`INSERT OR IGNORE INTO price_points (item_id, source, usual, listed, sold, trend_pct, last_seen, captured_at, context_json, job_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const ctx = context ? JSON.stringify(context) : null;
  txBegin(db);
  try {
    let n = 0;
    let skipped = 0;
    for (const p of points) {
      if (!Number.isInteger(Number(p.id)) || Number(p.id) <= 0) continue;
      const id = knownItemId(db, p.id);
      if (id == null) { skipped++; continue; }
      n += Number(ins.run(id, source, p.usual ?? null, p.listed ?? null, p.sold ?? null, p.trend ?? null, p.last_seen ?? null, capturedAt, ctx, jobId ?? null).changes);
    }
    txCommit(db);
    if (skipped) skipUnknown("price-points", skipped);
    return n;
  } catch (err) {
    txRollback(db);
    throw err;
  }
}

// Newest price point per item for a source, optionally limited to a site category (Use, Cash, ...) or a crate.
export function latestPriceList(db, { source = "cozy.markets", category = null, crate = null, sub = null } = {}) {
  // source "any": the newest price point per item from whichever site read it last (cozy.markets and meso.watch interchange)
  const any = source === "any";
  const where = any ? ["1=1"] : ["pp.source = ?"], args = any ? [] : [source];
  if (category) { where.push("(LOWER(i.site_category) = LOWER(?) OR LOWER(i.category) = LOWER(?))"); args.push(category, category); }
  if (sub) { where.push("LOWER(i.site_sub) = LOWER(?)"); args.push(sub); }
  if (crate) { where.push("i.crate = ?"); args.push(crate); }
  const rows = db.prepare(`
    SELECT i.id, i.name, i.category, i.site_category, i.site_sub, i.crate, i.icon_url, i.level,
           pp.usual, pp.listed, pp.sold, pp.trend_pct, pp.last_seen, pp.captured_at, pp.source
    FROM price_points pp JOIN items i ON i.id = pp.item_id
    WHERE ${where.join(" AND ")}
      AND pp.id = (SELECT p2.id FROM price_points p2 WHERE p2.item_id = pp.item_id ${any ? "" : "AND p2.source = pp.source"} ORDER BY p2.captured_at DESC, p2.id DESC LIMIT 1)
    ORDER BY i.name`).all(...args);
  const times = rows.map((r) => r.captured_at).sort();
  // a FULL read (a job that walked every page) is told apart from items the extension noticed while you browsed
  const full = db.prepare(`SELECT MAX(pp.captured_at) t FROM price_points pp JOIN items i ON i.id = pp.item_id WHERE ${where.join(" AND ")} AND pp.context_json LIKE '%"complete":true%'`).get(...args);
  return { source, category, crate, count: rows.length, newest: times[times.length - 1] ?? null, complete_newest: full?.t ?? null, oldest: times[0] ?? null, items: rows };
}

// ---- jobs: an app asks the extension for new data; the extension runs it on the site and reports back ----
const jobId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("");

export function createJob(db, { kind, params, returnUrl, createdBy }) {
  const id = jobId();
  db.prepare("INSERT INTO jobs (id, kind, params_json, status, created_by, return_url, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)")
    .run(id, kind, JSON.stringify(params || {}), createdBy ?? null, returnUrl ?? null, now());
  return getJob(db, id);
}
const jobRow = (r) => r && ({ id: r.id, kind: r.kind, params: JSON.parse(r.params_json || "{}"), status: r.status, progress: r.progress, created_by: r.created_by, return_url: r.return_url, created_at: r.created_at, started_at: r.started_at, finished_at: r.finished_at, result: r.result_json ? JSON.parse(r.result_json) : null });
export function getJob(db, id) { return jobRow(db.prepare(`SELECT ${cols("jobs")} FROM jobs WHERE id = ?`).get(id)); }
export function listJobs(db, { status = null, limit = 30 } = {}) {
  const rows = status
    ? db.prepare(`SELECT ${cols("jobs")} FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT ?`).all(status, limit)
    : db.prepare(`SELECT ${cols("jobs")} FROM jobs ORDER BY created_at DESC LIMIT ?`).all(limit);
  return rows.map(jobRow);
}
export function updateJob(db, id, { status, progress, result }) {
  const old = getJob(db, id);
  if (!old) return null;
  const started = status === "running" && !old.started_at ? now() : old.started_at;
  const finished = status === "done" || status === "failed" ? now() : old.finished_at;
  db.prepare("UPDATE jobs SET status = COALESCE(?, status), progress = COALESCE(?, progress), started_at = ?, finished_at = ?, result_json = COALESCE(?, result_json) WHERE id = ?")
    .run(status ?? null, progress ?? null, started, finished, result ? JSON.stringify(result) : null, id);
  return getJob(db, id);
}

// ---- item stats by name (cards, workbook, listing stats): the same item has different ids on different sites ----
/**
 * Two different items can share a name (a male and a female "Black Cloth Vest"; the "Blue Moon" earring and the "Blue Moon" top). Stats are kept per
 * item for those: the key is the name plus "#" and the item's id. An item with a unique name keeps the plain name key.
 */
export function statKey(db, name, itemId = null) {
  if (itemId == null) return nameKey(name);
  const n = db.prepare("SELECT COUNT(*) AS n FROM items WHERE LOWER(name) = LOWER(?)").get(name)?.n ?? 0;
  return n > 1 ? nameKey(name) + "#" + itemId : nameKey(name);
}
export function upsertItemStats(db, { name, source, status, capturedAt, stats, itemId = null }) {
  const key = statKey(db, name, itemId);
  const up = db.prepare(`INSERT INTO item_stats (name_key, name, stat, value, raw, source, status, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name_key, stat, source) DO UPDATE SET name=excluded.name, value=excluded.value, raw=excluded.raw, status=excluded.status, captured_at=excluded.captured_at`);
  txBegin(db);
  try {
    // the item it belongs to and the one stat name (lib/stat-names.mjs), when the columns exist (lib/game-link.mjs adds them)
    let link = null; try { link = db.prepare("UPDATE item_stats SET item_id = ?, std_stat = ? WHERE name_key = ? AND stat = ? AND source = ?"); } catch { /* older table */ }
    const owner = itemId != null ? Number(itemId) : (db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) LIMIT 2").all(name).length === 1 ? db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?)").get(name).id : null);
    for (const [stat, v] of Object.entries(stats)) up.run(key, name, stat, typeof v === "object" ? (v.value ?? null) : (Number.isFinite(v) ? v : null), typeof v === "object" ? (v.raw ?? null) : String(v), source, status ?? null, capturedAt ?? now());
    for (const stat of Object.keys(stats)) link?.run(owner, stdStat(stat), key, stat, source);
    txCommit(db);
  } catch (err) { txRollback(db); throw err; }
}
/** Stats for item rows ({ id, name }): items that share a name get only their own (name#id) rows, never the mixed ones of the plain name. */
export function itemStatsForRows(db, rows) {
  const dupNames = new Set(db.prepare("SELECT LOWER(name) AS n FROM items GROUP BY LOWER(name) HAVING COUNT(*) > 1").all().map((r) => r.n));
  const keyOf = (r) => (dupNames.has(String(r.name).toLowerCase()) ? nameKey(r.name) + "#" + r.id : nameKey(r.name));
  const keys = [...new Set(rows.map(keyOf))]; if (!keys.length) return new Map();
  const found = {};
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500);
    for (const r of db.prepare(`SELECT name_key, stat, value, raw, source, status, captured_at FROM item_stats WHERE name_key IN (${part.map(() => "?").join(",")})`).all(...part)) (found[r.name_key] ??= {})[r.stat] = { value: r.value, raw: r.raw, source: r.source, status: r.status, captured_at: r.captured_at };
  }
  return new Map(rows.map((r) => [r.id, found[keyOf(r)] || {}]));
}
export function itemStatsFor(db, names) {
  const keys = names.map(nameKey);
  if (!keys.length) return {};
  const rows = db.prepare(`SELECT name_key, stat, value, raw, source, status, captured_at FROM item_stats WHERE name_key IN (${keys.map(() => "?").join(",")})`).all(...keys);
  const out = {};
  for (const r of rows) (out[r.name_key] ??= {})[r.stat] = { value: r.value, raw: r.raw, source: r.source, status: r.status, captured_at: r.captured_at };
  return out;
}

// What the database knows, for status chips and the Sources & data page.
export function overview(db) {
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  return {
    items: one("SELECT COUNT(*) AS n FROM items").n,
    with_icon: one("SELECT COUNT(*) AS n FROM items WHERE icon_url IS NOT NULL").n,
    scans: one("SELECT COUNT(*) AS n, MAX(captured_at) AS newest FROM scans"),
    price_points: one("SELECT COUNT(*) AS n, MAX(captured_at) AS newest FROM price_points"),
    price_lists: db.prepare("SELECT COALESCE(i.site_category, i.category) AS category, COUNT(DISTINCT pp.item_id) AS items, MAX(pp.captured_at) AS newest FROM price_points pp JOIN items i ON i.id = pp.item_id GROUP BY COALESCE(i.site_category, i.category) ORDER BY category").all(),
    cards: one("SELECT COUNT(*) AS n, MAX(captured_at) AS newest FROM cards"),
    item_stats: one("SELECT COUNT(DISTINCT name_key) AS items, COUNT(*) AS rows FROM item_stats"),
    jobs: db.prepare("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status").all(),
  };
}

export function getPrefs(db, keys) {
  const out = {};
  const sel = db.prepare("SELECT value, updated_at FROM prefs WHERE key = ?");
  for (const k of keys) { const r = sel.get(k); if (r) out[k] = { value: JSON.parse(r.value), updated_at: r.updated_at }; }
  return out;
}
export function setPref(db, key, value) {
  db.prepare("INSERT INTO prefs (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(key, JSON.stringify(value), new Date().toISOString());
}

// The bargain hunt lives in lib/hunt-stats.mjs (one engine for every app and the extension); lib/hunt-compat.mjs keeps /api/hunt's old row shape.

/** Save a batch of ids from another site (kerning.gg, msclassicfashion.com, ...). Newest capture wins per (source, id). */
export function saveExternalIds(db, source, rows, capturedAt = new Date().toISOString()) {
  const up = db.prepare("INSERT INTO external_ids (source, ext_id, name, category, meta_json, captured_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source, ext_id) DO UPDATE SET name = excluded.name, category = excluded.category, meta_json = excluded.meta_json, captured_at = excluded.captured_at");
  txBegin(db);
  try { for (const r of rows) up.run(source, String(r.id), r.name ?? null, r.category ?? null, r.meta ? JSON.stringify(r.meta) : null, capturedAt); txCommit(db); }
  catch (e) { txRollback(db); throw e; }
  return rows.length;
}
/** @param {any} db @param {{ source?: string, q?: string, limit?: number }} [opts] */
export function externalIds(db, { source, q, limit = 500 } = {}) {
  const where = [], args = [];
  if (source) { where.push("source = ?"); args.push(source); }
  if (q) { where.push("name LIKE ?"); args.push("%" + q + "%"); }
  return db.prepare("SELECT source, ext_id, name, category, captured_at FROM external_ids" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY name LIMIT ?").all(...args, limit);
}
