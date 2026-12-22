import { idents } from "./sql-ident.mjs";
// Per-source poll state: when a source may be read again and how often it is worth reading. It schedules WHEN to poll; it never decides WHAT is read.
// The interval follows the measured change rate: a poll that found changes halves it (toward the floor), one that found none grows it by half (toward the ceiling).
export const START_S = 1800, FLOOR_S = 300, CEIL_S = 7200, RETRY_MAX_S = 6 * 3600;
const SOURCE_RE = /^[a-z0-9][a-z0-9._:-]{1,79}$/;
export const validSource = (s) => typeof s === "string" && SOURCE_RE.test(s);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Pure: the next interval in seconds and the wait before the next poll may start.
 * @param {{ prev_s?: number | null, status: number | string, changed?: boolean, retry_after_s?: number | null, floor_s?: number, ceil_s?: number, start_s?: number }} o
 * @returns {{ interval_s: number, wait_s: number }}
 */
export function nextInterval(o) {
  const floor = o.floor_s ?? FLOOR_S, ceil = o.ceil_s ?? CEIL_S, start = clamp(o.start_s ?? START_S, floor, ceil);
  const prev = clamp(Number.isFinite(o.prev_s) && o.prev_s > 0 ? Number(o.prev_s) : start, floor, ceil);
  const ra = Number.isFinite(o.retry_after_s) && Number(o.retry_after_s) > 0 ? Math.min(Number(o.retry_after_s), RETRY_MAX_S) : 0;
  const st = Number(o.status);
  if (st === 429 || st === 503) { const interval_s = clamp(Math.round(prev * 2), floor, ceil); return { interval_s, wait_s: Math.max(ra, interval_s) }; }
  if (!(st === 200 || st === 304)) { const interval_s = clamp(Math.round(prev * 1.5), floor, ceil); return { interval_s, wait_s: Math.max(ra, interval_s) }; }
  const changed = st === 200 && o.changed !== false;
  const interval_s = clamp(Math.round(changed ? prev / 2 : prev * 1.5), floor, ceil);
  return { interval_s, wait_s: Math.max(ra, interval_s) };
}

const COL_LIST = ["source", "etag", "last_modified", "next_ok_at", "last_changed_at", "last_checked_at", "checks", "changes", "interval_s"];

/** The stored state of a source (declared fields), plus now_ok: true when a poll may start. */
export function getState(db, source, now = Date.now()) {
  const r = db.prepare(`SELECT ${idents(COL_LIST, COL_LIST)} FROM source_state WHERE source = ?`).get(source);
  if (!r) return { source, etag: null, last_modified: null, next_ok_at: null, last_changed_at: null, last_checked_at: null, checks: 0, changes: 0, interval_s: START_S, ok_now: true };
  const t = r.next_ok_at ? Date.parse(r.next_ok_at) : 0;
  return { ...r, ok_now: !(t > now) };
}

/** Records one poll result and returns the new state. body: { source, status, etag?, last_modified?, changed?, retry_after_s? }. */
export function recordPoll(db, body, now = Date.now()) {
  const prev = getState(db, body.source, now), status = Number(body.status) || 0;
  const { interval_s, wait_s } = nextInterval({ prev_s: prev.interval_s, status, changed: body.changed, retry_after_s: body.retry_after_s });
  const ok = status === 200 || status === 304, changed = status === 200 && body.changed !== false;
  const at = new Date(now).toISOString(), nextOk = new Date(now + wait_s * 1000).toISOString();
  const etag = ok && body.etag ? String(body.etag).slice(0, 200) : prev.etag, lm = ok && body.last_modified ? String(body.last_modified).slice(0, 100) : prev.last_modified;
  db.prepare(`INSERT INTO source_state (${idents(COL_LIST, COL_LIST)}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET etag = excluded.etag, last_modified = excluded.last_modified, next_ok_at = excluded.next_ok_at, last_changed_at = excluded.last_changed_at,
      last_checked_at = excluded.last_checked_at, checks = excluded.checks, changes = excluded.changes, interval_s = excluded.interval_s`)
    .run(body.source, etag, lm, nextOk, changed ? at : prev.last_changed_at, at, prev.checks + 1, prev.changes + (changed ? 1 : 0), interval_s);
  return getState(db, body.source, now);
}
