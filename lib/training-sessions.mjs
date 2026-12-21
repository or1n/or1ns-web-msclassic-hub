// Training sessions (Maple Watch M7): start, stop, quick reset, tick (EXP and drops), list, per map. Bound parameters only, declared columns.
// `db` is a node:sqlite database with migration m28; `now` is injected so tests need no clock.
const iso = (ms) => new Date(ms).toISOString();

/** The running session of a profile, or null. */
export const active = (db, profile) => db.prepare(`SELECT id, map_id, map_name, started_at, ended_at, base_at, exp_gain, resets, paused_at, paused_ms FROM mwatch_sessions WHERE profile = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1`).get(profile) ?? null;

/** Counted time and rate: seconds since the last reset (or start) to the end (or now); EXP per hour from that. */
export function stats(row, nowMs) {
  const end = row.ended_at ? Date.parse(row.ended_at) : nowMs, pausedMs = pausedTotal(row, end);
  const seconds = Math.max(0, Math.round((end - Date.parse(row.base_at) - pausedMs) / 1000));
  return { seconds, expPerHour: seconds >= 1 ? Math.round((row.exp_gain * 3600) / seconds) : 0 };
}
/** Paused milliseconds up to `end`: folded pauses plus the open one. */
const pausedTotal = (row, end) => (row.paused_ms || 0) + (row.paused_at ? Math.max(0, end - Date.parse(row.paused_at)) : 0);

export function start(db, profile, { mapId = null, mapName = "" }, nowMs) {
  stop(db, profile, nowMs);
  const at = iso(nowMs);
  const r = db.prepare("INSERT INTO mwatch_sessions (profile, map_id, map_name, started_at, base_at) VALUES (?, ?, ?, ?, ?)").run(profile, mapId, String(mapName).slice(0, 80), at, at);
  return get(db, Number(r.lastInsertRowid), nowMs);
}
export function stop(db, profile, nowMs) {
  const a = active(db, profile); if (!a) return null;
  db.prepare("UPDATE mwatch_sessions SET ended_at = ?, paused_ms = paused_ms + CASE WHEN paused_at IS NULL THEN 0 ELSE MAX(0, CAST((julianday(?) - julianday(paused_at)) * 86400000 AS INTEGER)) END, paused_at = NULL WHERE id = ?").run(iso(nowMs), iso(nowMs), a.id);
  return get(db, a.id, nowMs);
}
/** Quick reset: EXP, time (the base moves to now) and drops go to zero. */
export function reset(db, profile, nowMs) {
  const a = active(db, profile); if (!a) return null;
  db.prepare("UPDATE mwatch_sessions SET base_at = ?, exp_gain = 0, resets = resets + 1, paused_ms = 0, paused_at = CASE WHEN paused_at IS NULL THEN NULL ELSE ? END WHERE id = ?").run(iso(nowMs), iso(nowMs), a.id);
  db.prepare("DELETE FROM mwatch_session_drops WHERE session_id = ?").run(a.id);
  return get(db, a.id, nowMs);
}
/** Pause: counting and the clock stop until resume. Pausing twice changes nothing. */
export function pause(db, profile, nowMs) {
  const a = active(db, profile); if (!a) return null;
  if (!a.paused_at) db.prepare("UPDATE mwatch_sessions SET paused_at = ? WHERE id = ?").run(iso(nowMs), a.id);
  return get(db, a.id, nowMs);
}
/** Resume: the paused span is added to the paused total. Resuming when not paused changes nothing. */
export function resume(db, profile, nowMs) {
  const a = active(db, profile); if (!a) return null;
  if (a.paused_at) db.prepare("UPDATE mwatch_sessions SET paused_ms = paused_ms + ?, paused_at = NULL WHERE id = ?").run(Math.max(0, nowMs - Date.parse(a.paused_at)), a.id);
  return get(db, a.id, nowMs);
}
/** Adds EXP gained (a delta) and drops [{ itemId, qty }] to the running session. */
export function tick(db, profile, { exp = 0, drops = [] }, nowMs) {
  const a = active(db, profile); if (!a) return null;
  if (a.paused_at) return get(db, a.id, nowMs);   // paused: nothing is counted
  if (exp > 0) db.prepare("UPDATE mwatch_sessions SET exp_gain = exp_gain + ? WHERE id = ?").run(exp, a.id);
  const ins = db.prepare("INSERT INTO mwatch_session_drops (session_id, item_id, qty, at) VALUES (?, ?, ?, ?)");
  for (const d of drops) ins.run(a.id, d.itemId, d.qty, iso(nowMs));
  return get(db, a.id, nowMs);
}
export function get(db, id, nowMs) {
  const row = db.prepare(`SELECT id, map_id, map_name, started_at, ended_at, base_at, exp_gain, resets, paused_at, paused_ms FROM mwatch_sessions WHERE id = ?`).get(id); if (!row) return null;
  const drops = db.prepare("SELECT item_id, SUM(qty) AS qty FROM mwatch_session_drops WHERE session_id = ? GROUP BY item_id ORDER BY qty DESC LIMIT 100").all(id);
  return { id: row.id, mapId: row.map_id, mapName: row.map_name, startedAt: row.started_at, endedAt: row.ended_at, resets: row.resets, paused: !!row.paused_at, pausedSeconds: Math.round(pausedTotal(row, row.ended_at ? Date.parse(row.ended_at) : nowMs) / 1000), exp: row.exp_gain, ...stats(row, nowMs), drops: drops.map((d) => ({ itemId: d.item_id, qty: d.qty })) };
}
export function list(db, profile, { mapId = null, limit = 50 } = {}, nowMs) {
  const cap = Math.max(1, Math.min(200, limit));
  const rows = mapId == null ? db.prepare("SELECT id FROM mwatch_sessions WHERE profile = ? ORDER BY id DESC LIMIT ?").all(profile, cap)
    : db.prepare("SELECT id FROM mwatch_sessions WHERE profile = ? AND map_id = ? ORDER BY id DESC LIMIT ?").all(profile, mapId, cap);
  return rows.map((r) => get(db, r.id, nowMs));
}
/** Per map: sessions, total seconds, EXP and the average EXP per hour over the counted time. */
export function byMap(db, profile, nowMs) {
  const rows = db.prepare(`SELECT id, map_id, map_name, started_at, ended_at, base_at, exp_gain, resets, paused_at, paused_ms FROM mwatch_sessions WHERE profile = ? ORDER BY id DESC LIMIT 1000`).all(profile), m = new Map();
  for (const r of rows) {
    const k = r.map_id ?? -1, e = m.get(k) ?? { mapId: r.map_id, mapName: r.map_name, sessions: 0, seconds: 0, exp: 0 };
    e.sessions++; e.seconds += stats(r, nowMs).seconds; e.exp += r.exp_gain; m.set(k, e);
  }
  return [...m.values()].map((e) => ({ ...e, expPerHour: e.seconds ? Math.round((e.exp * 3600) / e.seconds) : 0 })).sort((a, b) => b.seconds - a.seconds).slice(0, 200);
}
