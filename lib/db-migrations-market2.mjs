// Additive only: new tables and columns; no existing row is read or changed. backup: openDb copies the database first.
import { tbl, ident, oneOf } from "./sql-ident.mjs";
const addCols = (db, table, cols) => { const have = new Set(db.prepare("SELECT name FROM pragma_table_info(?)").all(table).map((r) => r.name)); for (const [c, t] of cols) if (!have.has(c)) db.exec(`ALTER TABLE ${tbl(db, table)} ADD COLUMN ${ident(c, cols.map((x) => x[0]))} ${oneOf(t, ["TEXT", "INTEGER", "REAL"])}`); };

export const MARKET2_MIGRATIONS = [
  { name: "m43-rate-limit-detail", backup: true, sql: "", run: (db) => {
    addCols(db, "rate_limits", [["kind", "TEXT"], ["status", "TEXT"], ["sent_at", "TEXT"], ["hit_at", "TEXT"], ["gap_ms", "INTEGER"], ["in_flight", "INTEGER"],
      ["n10", "INTEGER"], ["n60", "INTEGER"], ["n600", "INTEGER"], ["n3600", "INTEGER"], ["retry_after_ms", "INTEGER"], ["src", "TEXT"], ["epoch", "INTEGER"], ["cleared_at", "TEXT"], ["received_at", "TEXT"]]);
    db.exec("CREATE INDEX IF NOT EXISTS rate_limits_host ON rate_limits(host, at)");
  } },
  { name: "m44-market-quality-poll-keys", backup: true, sql: `
    CREATE TABLE IF NOT EXISTS price_quality (kind TEXT NOT NULL, item_id INTEGER NOT NULL, sig TEXT NOT NULL, price INTEGER, reason TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (kind, item_id, sig)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS item_poll (site TEXT NOT NULL, item_id INTEGER NOT NULL, ds TEXT NOT NULL, last_poll TEXT NOT NULL, n REAL NOT NULL, changed REAL NOT NULL, sum_hours REAL NOT NULL, PRIMARY KEY (site, item_id, ds)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ingest_keys (key TEXT PRIMARY KEY, path TEXT NOT NULL, sha TEXT NOT NULL, status INTEGER NOT NULL, response TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS forecast_log (item_id INTEGER NOT NULL, made_day TEXT NOT NULL, horizon INTEGER NOT NULL, model TEXT NOT NULL, price INTEGER NOT NULL, q10 INTEGER, q50 INTEGER NOT NULL, q90 INTEGER, actual INTEGER, scored_at TEXT, PRIMARY KEY (item_id, made_day, horizon, model)) WITHOUT ROWID;
  ` },
  { name: "m45-job-lease", backup: true, sql: "", run: (db) => addCols(db, "job_meta", [["lease_owner", "TEXT"], ["lease_until", "TEXT"]]) },
];
