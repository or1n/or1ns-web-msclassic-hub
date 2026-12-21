// Maple Watch migrations (M7 training sessions, M10 pause): kept in their own file so db-migrations.mjs stays under the line limit. Appended to ALL_MIGRATIONS there.
export const MWATCH_MIGRATIONS = [
  // m28 (Maple Watch M7): training sessions. One row per session (map, start, stop, reset point, EXP counter) and the drops of the current counting run. New tables only.
  { name: "m28-mwatch-sessions", backup: true, sql: `
    CREATE TABLE IF NOT EXISTS mwatch_sessions (
      id INTEGER PRIMARY KEY, profile TEXT NOT NULL, map_id INTEGER, map_name TEXT, started_at TEXT NOT NULL, ended_at TEXT, base_at TEXT NOT NULL,
      exp_gain INTEGER NOT NULL DEFAULT 0, resets INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS mwatch_sessions_profile ON mwatch_sessions(profile, started_at);
    CREATE TABLE IF NOT EXISTS mwatch_session_drops (
      id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES mwatch_sessions(id) ON DELETE CASCADE, item_id INTEGER NOT NULL, qty INTEGER NOT NULL, at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mwatch_session_drops_s ON mwatch_session_drops(session_id);
  ` },
  { name: "m29-mwatch-session-pause", backup: true, sql: "", /* M10 pause: paused_at = current pause start, paused_ms = folded paused time */ run: (db) => { const c = db.prepare("PRAGMA table_info(mwatch_sessions)").all().map((x) => x.name); if (!c.includes("paused_at")) db.exec("ALTER TABLE mwatch_sessions ADD COLUMN paused_at TEXT"); if (!c.includes("paused_ms")) db.exec("ALTER TABLE mwatch_sessions ADD COLUMN paused_ms INTEGER NOT NULL DEFAULT 0"); } },
];
