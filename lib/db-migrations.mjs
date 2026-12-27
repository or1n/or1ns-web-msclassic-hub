import { AREA_SQL } from "./game-areas.mjs";
import { refreshIdentity } from "./resolve-item.mjs";
import { MWATCH_MIGRATIONS } from "./db-migrations-mwatch.mjs";
import { MARKET_MIGRATIONS } from "./db-migrations-market.mjs";
import { MARKET2_MIGRATIONS } from "./db-migrations-market2.mjs";
// The hub database's schema as a list of named migrations (applied once each, in a transaction, by db.mjs). Never edit an old one: append.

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
export const ENSURE_SQL = `
  CREATE INDEX IF NOT EXISTS items_meowdb ON items(meowdb_id) WHERE meowdb_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS items_game ON items(game_id) WHERE game_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS items_name_lower ON items(LOWER(name));
  -- an item id that was merged into another (lib/item-index.mjs relinkItem): later writes for the old id go to the new one
  CREATE TABLE IF NOT EXISTS item_merges (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL, merged_at TEXT NOT NULL);
`;

/** Every migration by name. m01..m12 are the numbered list above; later ones are appended here and never edited. */
/** @type {{ name: string, sql: string, backup?: boolean, run?: (db: any, ctx?: { dataDir?: string }) => void }[]} */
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
  // m23 (D4 NX Ledger): one price per Cash item per day, written once and never replaced (INSERT OR IGNORE), so a stored day is never fetched or taken twice.
  // source "hub" is the hub's own daily snapshot of the usual price; "cozy.markets" is a backfilled past day (lib/nx-ledger.mjs).
  { name: "m23-nx-ledger-days", sql: `
    CREATE TABLE IF NOT EXISTS nx_ledger_days (
      item_id INTEGER NOT NULL, day TEXT NOT NULL, price INTEGER NOT NULL, source TEXT NOT NULL, captured_at TEXT NOT NULL,
      PRIMARY KEY (item_id, day)
    ) WITHOUT ROWID;
  ` },
  // m24 (C4): one item, one id. item_canon maps every hub item to its game id (state resolved | ambiguous | unresolved, never guessed), item_sources every
  // source's own id (cozy.markets, meowdb.com, game, meso.watch, NX catalog, Scroll Lab ...), item_lineage which source each field came from. Additive: no item
  // row is changed or deleted. backup: openDb takes a VACUUM INTO copy first and records it in migration_backups. Dry run: node scripts/item-identity.mjs
  { name: "m24-item-identity", backup: true, sql: `
    CREATE TABLE IF NOT EXISTS item_canon (
      item_id INTEGER PRIMARY KEY, canon_id INTEGER, state TEXT NOT NULL CHECK (state IN ('resolved', 'ambiguous', 'unresolved')),
      how TEXT, reason TEXT, candidates_json TEXT, resolved_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS item_canon_canon ON item_canon(canon_id) WHERE canon_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS item_canon_state ON item_canon(state);
    CREATE TABLE IF NOT EXISTS item_sources (
      source TEXT NOT NULL, source_id TEXT NOT NULL, item_id INTEGER NOT NULL, canon_id INTEGER, name TEXT, how TEXT, seen_at TEXT NOT NULL,
      PRIMARY KEY (source, source_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS item_sources_item ON item_sources(item_id);
    CREATE TABLE IF NOT EXISTS item_lineage (
      item_id INTEGER NOT NULL, field TEXT NOT NULL, source TEXT NOT NULL, detail TEXT, noted_at TEXT NOT NULL,
      PRIMARY KEY (item_id, field)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS migration_backups (name TEXT PRIMARY KEY, file TEXT NOT NULL, bytes INTEGER, at TEXT NOT NULL);
  `, run: (db, ctx) => { refreshIdentity(db, ctx?.dataDir); } },
  // m25 (D7): data read from cozy.markets pages as inert fields. No player, shop or owner name is stored in any of these tables.
  { name: "m25-site-data", sql: `
    CREATE TABLE IF NOT EXISTS item_drop_sources (
      item_id INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, level INTEGER, maps_json TEXT, score INTEGER, seen_at TEXT NOT NULL,
      PRIMARY KEY (item_id, kind, ref)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS item_history_days (
      item_id INTEGER NOT NULL, day TEXT NOT NULL, sales INTEGER, volume INTEGER, listings INTEGER, low REAL, listed_median REAL, sold_median REAL, usual REAL, captured_at TEXT NOT NULL,
      PRIMARY KEY (item_id, day)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS market_deals (
      sig TEXT PRIMARY KEY, item_id INTEGER NOT NULL, price INTEGER NOT NULL, usual INTEGER, pct_below REAL, channel INTEGER, room INTEGER, tags_json TEXT, day TEXT NOT NULL, captured_at TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS market_deals_time ON market_deals(captured_at);
    CREATE TABLE IF NOT EXISTS shop_stock (
      sig TEXT PRIMARY KEY, item_id INTEGER NOT NULL, qty INTEGER NOT NULL, price INTEGER NOT NULL, fm INTEGER, channel INTEGER, room INTEGER, day TEXT NOT NULL, captured_at TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS shop_stock_item ON shop_stock(item_id, day);
    CREATE TABLE IF NOT EXISTS market_pulse (
      hour TEXT PRIMARY KEY, listings_seen INTEGER, shops_scanned INTEGER, sales_spotted INTEGER, deals_under_fm INTEGER, captured_at TEXT NOT NULL
    ) WITHOUT ROWID;
  ` },
  // m25 (D8): the job queue. One side row per job: tries, back-off, stop request, progress numbers, the extension's checkpoint. The jobs table is not changed.
  { name: "m25-job-queue", sql: `
    CREATE TABLE IF NOT EXISTS job_meta (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3,
      next_run_at TEXT, stop_requested INTEGER NOT NULL DEFAULT 0, done INTEGER, total INTEGER, updated_at TEXT, phase_at INTEGER, phase_done0 INTEGER,
      state_json TEXT, last_error TEXT
    );
    CREATE INDEX IF NOT EXISTS job_meta_due ON job_meta(next_run_at) WHERE next_run_at IS NOT NULL;
  ` },
  // m26 (naming): Maple Watch's table carries the product name: watch_map_time -> mwatch_map_time. Rename only (rows, key and data untouched), repeatable:
  // does nothing when the old table is gone or the new one exists. backup: openDb takes a VACUUM INTO copy first and records it in migration_backups.
  { name: "m26-rename-mwatch-map-time", backup: true, sql: "", run: (db) => {
    const has = (n) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(n);
    if (has("watch_map_time") && !has("mwatch_map_time")) db.exec("ALTER TABLE watch_map_time RENAME TO mwatch_map_time");
  } },
  // m27 (chart reader): the series of the chart on a cozy.markets item page, read from the chart library's data object (never a picture). One row per item, chart and
  // series; points_json is [[x, y], ...] (at most 1500); hash makes a repeated upload a no-op. New table only. backup: openDb takes a VACUUM INTO copy first.
  { name: "m27-item-chart-series", backup: true, sql: `
    CREATE TABLE IF NOT EXISTS item_chart_series (
      item_id INTEGER NOT NULL, chart_key TEXT NOT NULL, lib TEXT NOT NULL, title TEXT, series TEXT NOT NULL, n INTEGER NOT NULL, points_json TEXT NOT NULL, hash TEXT NOT NULL, captured_at TEXT NOT NULL,
      PRIMARY KEY (item_id, chart_key, series)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS item_chart_series_time ON item_chart_series(captured_at);
  ` },
  ...MWATCH_MIGRATIONS,
  ...MARKET_MIGRATIONS,
  ...MARKET2_MIGRATIONS,
  // m46 (T112): spawn positions, weapon reach, skill hit areas and looks from the game files. New tables and indexes only; lib/game-areas.mjs fills them.
  { name: "m46-game-areas", sql: AREA_SQL },
];
