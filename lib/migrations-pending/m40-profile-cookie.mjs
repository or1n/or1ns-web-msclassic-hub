// T13 (C2), READY BUT NOT RUN. Moves the current single-owner data (profile "default") to the owner's new random profile id.
// It is NOT in ALL_MIGRATIONS and no code imports it: it only runs when the owner runs scripts/apply-pending-migration.mjs (see the T13 note in docs/ROADMAP.md).
// Why a re-key and no new column: every per-person table already carries `profile` (mwatch_sessions, mwatch_map_time) or a profile in its key
// (prefs.json: doc.<profile>.<app>, filters.<profile>). In cookie mode that profile value IS the profile_id (32 hex), so queries keep their `WHERE profile = ?`.
// Order: 1 backup (VACUUM INTO, recorded in migration_backups), 2 re-key inside one transaction, 3 the prefs file re-keyed by the caller through rekeyPrefs().
// Idempotent: a second run finds no "default" rows. Refuses a target that is not 32 hex or already holds rows (never merges two people).
export const NAME = "m40-profile-cookie";
const ID = /^[a-f0-9]{32}$/;

/** SQL tables with a `profile` column: [table, extra check that the table exists]. */
export const PROFILE_TABLES = ["mwatch_sessions", "mwatch_map_time"];

/** Fixed statements per table (no SQL text is built from a name). */
const COUNT_DEFAULT = { mwatch_sessions: (db) => db.prepare("SELECT COUNT(*) AS n FROM mwatch_sessions WHERE profile = 'default'").get(), mwatch_map_time: (db) => db.prepare("SELECT COUNT(*) AS n FROM mwatch_map_time WHERE profile = 'default'").get() };
const COUNT_OF = { mwatch_sessions: (db, p) => db.prepare("SELECT COUNT(*) AS n FROM mwatch_sessions WHERE profile = ?").get(p), mwatch_map_time: (db, p) => db.prepare("SELECT COUNT(*) AS n FROM mwatch_map_time WHERE profile = ?").get(p) };
const MOVE = { mwatch_sessions: (db, to) => db.prepare("UPDATE mwatch_sessions SET profile = ? WHERE profile = 'default'").run(to), mwatch_map_time: (db, to) => db.prepare("UPDATE mwatch_map_time SET profile = ? WHERE profile = 'default'").run(to) };
const has = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

/** What would change, without changing anything. @returns {{ table: string, rows: number }[]} */
export function plan(db) { return PROFILE_TABLES.filter((t) => has(db, t)).map((table) => ({ table, rows: /** @type {any} */ (COUNT_DEFAULT[table](db)).n })); }

/**
 * @param {import("node:sqlite").DatabaseSync} db @param {{ to: string, backup?: (name: string) => void }} o
 * @returns {{ moved: Record<string, number> }}
 */
export function run(db, { to, backup }) {
  if (!ID.test(String(to))) throw new Error("target profile id must be 32 hex characters");
  const todo = plan(db).filter((p) => p.rows);
  if (!todo.length) return { moved: Object.fromEntries(plan(db).map((p) => [p.table, 0])) };   // nothing under "default": already done
  for (const t of todo.map((p) => p.table)) if (/** @type {any} */ (COUNT_OF[t](db, to)).n) throw new Error(`${t} already holds rows for ${to}`);
  backup?.(NAME);   // the caller takes the VACUUM INTO copy first (openDb does this for a { backup: true } migration)
  const moved = {};
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const t of PROFILE_TABLES.filter((x) => has(db, x))) moved[t] = Number(MOVE[t](db, to).changes);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { moved };
}

/**
 * The same re-key for the prefs document store (a plain object of key -> record, as lib/prefs-file.mjs keeps it).
 * Moves "doc.default.<app>" and "filters.default" to the new id; never overwrites a key that exists. Returns the new object and the count.
 * @param {Record<string, any>} prefs @param {string} to
 */
export function rekeyPrefs(prefs, to) {
  if (!ID.test(String(to))) throw new Error("target profile id must be 32 hex characters");
  const out = { ...prefs }; let n = 0;
  for (const k of Object.keys(prefs)) {
    const m = /^(doc)\.default\.(.+)$/.exec(k) || /^(filters)\.default()$/.exec(k);
    if (!m) continue;
    const nk = m[1] === "doc" ? `doc.${to}.${m[2]}` : `filters.${to}`;
    if (nk in out) continue;
    out[nk] = prefs[k]; delete out[k]; n++;
  }
  return { prefs: out, moved: n };
}
