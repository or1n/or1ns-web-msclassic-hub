// The MSClassic central database (SQLite, built into Node 22+; no install). One file: data/msclassic.db.
// Raw files stay in data/ as the archive; this database is the index every app and the extension queries.
// Schema versions are kept in PRAGMA user_version; each migration runs once, in a transaction.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Node prints a warning for the (stable enough) sqlite module; keep the console quiet for it.
const origEmit = process.emit;
process.emit = function (name, data, ...rest) {
  if (name === "warning" && data && /SQLite/.test(String(data.message))) return false;
  return origEmit.call(this, name, data, ...rest);
};

const MIGRATIONS = [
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
];

export function openDb(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const version = db.prepare("PRAGMA user_version").get().user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return db;
}

const now = () => new Date().toISOString();

// Insert or update items (catalogue). Placeholder names never replace real ones.
export function upsertItems(db, items) {
  const isPlaceholder = (n) => !n || /^(item \d+|meowdb|cozy market.*)$/i.test(String(n).trim());
  const find = db.prepare("SELECT * FROM items WHERE id = ?");
  const insert = db.prepare(`INSERT INTO items (id, name, category, subtype, crate, usual, favorite, source, last_scanned, lowest, listings, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const update = db.prepare(`UPDATE items SET name=?, category=?, subtype=?, crate=?, usual=?, favorite=?, source=?, last_scanned=?, lowest=?, listings=?, updated_at=? WHERE id=?`);
  db.exec("BEGIN");
  try {
    for (const it of items) {
      const id = Number(it.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const old = find.get(id);
      if (!old) {
        insert.run(id, it.name || `Item ${id}`, it.category || "Other", it.subtype ?? null, it.crate ?? null, it.usual ?? null, it.favorite ? 1 : 0, it.source ?? null, it.last_scanned ?? null, it.lowest ?? null, it.listings ?? null, now());
      } else {
        const newer = !old.last_scanned || (it.last_scanned && Date.parse(it.last_scanned) >= Date.parse(old.last_scanned));
        update.run(
          isPlaceholder(it.name) ? old.name : it.name,
          it.category || old.category,
          it.subtype ?? old.subtype,
          it.crate ?? old.crate,
          it.usual ?? old.usual,
          typeof it.favorite === "boolean" ? (it.favorite ? 1 : 0) : old.favorite,
          it.source ?? old.source,
          newer ? (it.last_scanned ?? old.last_scanned) : old.last_scanned,
          newer ? (it.lowest ?? old.lowest) : old.lowest,
          newer ? (it.listings ?? old.listings) : old.listings,
          now(),
          id,
        );
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// Store one scan (one item, one window) with all its listings. Returns the scan id.
export function insertScan(db, { itemId, windowLabel, windowSeconds, capturedAt, source, rawFile, filter, listings }) {
  db.exec("BEGIN");
  try {
    const r = db.prepare(`INSERT INTO scans (item_id, window_label, window_seconds, captured_at, source, raw_file, listing_count, filter_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(itemId, windowLabel, windowSeconds ?? null, capturedAt, source ?? null, rawFile ?? null, listings.length, filter ? JSON.stringify(filter) : null);
    const scanId = Number(r.lastInsertRowid);
    const ins = db.prepare(`INSERT INTO listings (scan_id, item_id, price, qty, slots, max_slots, stats_json, sold, confirmed, listed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const l of listings) {
      ins.run(scanId, itemId, Math.round(Number(l.price)), l.qty ?? 1, l.slots ?? null, l.max_slots ?? null,
        l.stats ? JSON.stringify(l.stats) : null, l.sold ? 1 : 0, l.confirmed ? 1 : 0, l.listed_at ?? null);
    }
    db.exec("COMMIT");
    return scanId;
  } catch (err) {
    db.exec("ROLLBACK");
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
  const lst = db.prepare("SELECT price, qty, slots, max_slots, stats_json, sold, confirmed, listed_at FROM listings WHERE scan_id = ? ORDER BY price");
  return rows.map((r) => ({
    ...r,
    listings: lst.all(r.scan_id).map((l) => ({ price: l.price, qty: l.qty, slots: l.slots, max_slots: l.max_slots, sold: !!l.sold, confirmed: !!l.confirmed, listed_at: l.listed_at, stats: l.stats_json ? JSON.parse(l.stats_json) : {} })),
  }));
}

export function listItems(db) {
  return db.prepare("SELECT * FROM items ORDER BY id").all();
}

export function itemsSummary(db) {
  return db.prepare(`SELECT COUNT(*) AS items,
      (SELECT COUNT(*) FROM scans) AS scans,
      (SELECT COUNT(*) FROM listings) AS listings,
      (SELECT COUNT(*) FROM cards) AS cards,
      (SELECT COUNT(*) FROM captures) AS captures FROM items`).get();
}
