// Hub job queue (ROADMAP D8): what the extension reports about a job, turned into a queue the hub pages can show and control.
//   - progress as a number: "scanned 5 of 20" gives done 5, total 20, a percentage and an ETA from the speed of the current phase
//   - retries: a failed job goes back to pending after a back-off (30 s, 2 min, 10 min) up to 3 attempts, unless the error can never be fixed by trying again
//   - stop: a pending job stops at once, a running one gets stop_requested and the extension sees it in the answer to its next progress post
//   - resume: the extension may post a checkpoint (its own bookkeeping, at most 256 KB); a retried job gets it back
// The side table job_meta (migration m25) holds all of this; the jobs table keeps its old shape.
import { getJob } from "./db.mjs";

export const MAX_ATTEMPTS = 3;
export const BACKOFF_S = [30, 120, 600];
export const STATE_MAX = 256 * 1024;
/** Errors a second try cannot fix: the extension is too old, or the job was opened on the wrong site. */
export const FATAL = /older than the hub|open this job on|no allowed page|has no category|blocked us/i;
/** A claim lasts this long without a heartbeat (a hidden tab may only wake once a minute). */
export const LEASE_MS = 180e3;
const FINAL = new Set(["done", "failed", "stopped"]);

/** "scanned 5 of 20: Name" -> { done: 5, total: 20 } (the last "N of M" in the text); null when there is none. @param {unknown} text */
export function progressCounts(text) {
  const all = [...String(text ?? "").matchAll(/(\d[\d,]*)\s+of\s+(\d[\d,]*)/g)];
  const m = all[all.length - 1];
  if (!m) return null;
  const done = Number(m[1].replaceAll(",", "")), total = Number(m[2].replaceAll(",", ""));
  return Number.isFinite(done) && Number.isFinite(total) && total > 0 && done <= total ? { done, total } : null;
}

/** Whole percent, 0 to 100, or null without a total. @param {number|null|undefined} done @param {number|null|undefined} total */
export function pctOf(done, total) {
  if (!(total > 0) || done == null || !(done >= 0)) return null;
  return Math.min(100, Math.round((done / total) * 100));
}

/**
 * Seconds left at the speed of the current phase (since phaseAt, from phaseDone0 items done then); null while there is nothing to measure.
 * @param {{ done: number|null, total: number|null, phaseAt: number|null, phaseDone0: number|null, now: number }} o
 */
export function etaSeconds({ done, total, phaseAt, phaseDone0, now }) {
  if (!(total > 0) || done == null || phaseAt == null) return null;
  if (done >= total) return 0;
  const n = done - (phaseDone0 ?? 0), elapsed = (now - phaseAt) / 1000;
  if (!(n > 0) || !(elapsed > 0)) return null;
  return Math.round((elapsed / n) * (total - done));
}

/** Seconds to wait before attempt number `attempt` + 1 (attempt = tries made so far, 1 based). @param {number} attempt */
export const backoffSeconds = (attempt) => BACKOFF_S[Math.min(Math.max(1, attempt), BACKOFF_S.length) - 1];

const iso = (ms) => new Date(ms).toISOString();

/** @param {any} db @param {string} id */
function metaRow(db, id) {
  return db.prepare("SELECT job_id, attempts, max_attempts, next_run_at, stop_requested, done, total, updated_at, phase_at, phase_done0, state_json, last_error, lease_owner, lease_until FROM job_meta WHERE job_id = ?").get(id) ?? null;
}
/** The meta row of a job, created on first use. @param {any} db @param {string} id */
function ensureMeta(db, id) {
  db.prepare("INSERT OR IGNORE INTO job_meta (job_id, attempts, max_attempts, stop_requested) VALUES (?, 0, ?, 0)").run(id, MAX_ATTEMPTS);
  return metaRow(db, id);
}

/** What a page or the extension sees of one job: the job plus its queue state. @param {any} db @param {string} id @param {number} [now] */
export function queueView(db, id, now = Date.now()) {
  const job = getJob(db, id);
  if (!job) return null;
  const m = metaRow(db, id) ?? { attempts: 0, max_attempts: MAX_ATTEMPTS, next_run_at: null, stop_requested: 0, done: null, total: null, phase_at: null, phase_done0: null, state_json: null, last_error: null };
  const running = job.status === "running";
  const due = m.next_run_at ? Date.parse(m.next_run_at) : null;
  let state = null; try { state = m.state_json ? JSON.parse(m.state_json) : null; } catch { state = null; }
  return {
    ...job, attempts: m.attempts, max_attempts: m.max_attempts, next_run_at: m.next_run_at, stop_requested: !!m.stop_requested,
    done: m.done, total: m.total, pct: job.status === "done" ? 100 : pctOf(m.done, m.total),
    eta_s: running ? etaSeconds({ done: m.done, total: m.total, phaseAt: m.phase_at, phaseDone0: m.phase_done0, now }) : null,
    retry_in_s: job.status === "pending" && due != null ? Math.max(0, Math.round((due - now) / 1000)) : null,
    error: m.last_error ?? (job.result && typeof job.result.error === "string" ? job.result.error : null), state,
  };
}

/** The slim row for the queue page: no params, no result, no checkpoint. @param {ReturnType<typeof queueView>} v */
export function slimView(v, openUrl = null) {
  if (!v) return null;
  const p = v.params || {}, n = [p.ids, p.meowdb_ids, p.game_ids, p.names].map((a) => (Array.isArray(a) ? a.length : 0)).find((x) => x > 0) ?? null;
  return {
    id: v.id, kind: v.kind, status: v.status, progress: v.progress ?? null, created_at: v.created_at, started_at: v.started_at, finished_at: v.finished_at,
    attempts: v.attempts, max_attempts: v.max_attempts, next_run_at: v.next_run_at, retry_in_s: v.retry_in_s, stop_requested: v.stop_requested,
    done: v.done, total: v.total, pct: v.pct, eta_s: v.eta_s, error: v.error ? String(v.error).slice(0, 300) : null, items: n,
    can_stop: v.status === "pending" || v.status === "running", can_retry: (v.status === "failed" || v.status === "stopped"),
    open_url: openUrl && v.status === "pending" ? openUrl(v) : null,
  };
}

/** A running job the extension has not reported on for this long was abandoned (tab closed, browser quit). */
export const STALE_MS = 30 * 60e3;
/** @param {any} db @param {number} [now] */
export function reapStale(db, now = Date.now()) {
  // an expired lease: the runner is gone. Back to the queue (checkpoint kept) while tries are left.
  for (const { id } of db.prepare("SELECT j.id FROM jobs j JOIN job_meta m ON m.job_id = j.id WHERE j.status = 'running' AND m.lease_until IS NOT NULL AND m.lease_until < ?").all(iso(now))) {
    const job = getJob(db, id), m = ensureMeta(db, id), again = !m.stop_requested && m.attempts < m.max_attempts, error = "the tab running it went away";
    setStatus(db, id, { status: m.stop_requested ? "stopped" : again ? "pending" : "failed", progress: again ? "waiting to resume" : error, started: job.started_at, finished: again ? null : iso(now) });
    db.prepare("UPDATE job_meta SET last_error = ?, next_run_at = ?, updated_at = ?, lease_owner = NULL, lease_until = NULL WHERE job_id = ?").run(error, again ? iso(now) : null, iso(now), id);
  }
  const rows = db.prepare("SELECT j.id FROM jobs j LEFT JOIN job_meta m ON m.job_id = j.id WHERE j.status = 'running' AND COALESCE(m.updated_at, j.started_at, j.created_at) < ?").all(iso(now - STALE_MS));
  for (const { id } of rows) {
    const job = getJob(db, id), m = ensureMeta(db, id), status = m.stop_requested ? "stopped" : "failed", error = "no report from the extension for 30 minutes";
    setStatus(db, id, { status, progress: error, started: job.started_at, finished: iso(now) });
    db.prepare("UPDATE job_meta SET last_error = ?, updated_at = ? WHERE job_id = ?").run(error, iso(now), id);
  }
}

/** The newest jobs, slim, newest first. @param {any} db @param {{ limit?: number, now?: number, openUrl?: ((job: any) => string | null) | null }} [o] */
export function listQueue(db, { limit = 50, now = Date.now(), openUrl = null } = {}) {
  reapStale(db, now);
  const ids = db.prepare("SELECT id FROM jobs ORDER BY created_at DESC, id LIMIT ?").all(Math.max(1, Math.min(200, limit))).map((r) => r.id);
  return ids.map((id) => slimView(queueView(db, id, now), openUrl));
}

/** @param {any} db @param {string} id @param {{ status: string, progress?: string | null, started?: string | null, finished?: string | null, result?: any }} o */
function setStatus(db, id, { status, progress, started, finished, result }) {
  db.prepare("UPDATE jobs SET status = ?, progress = COALESCE(?, progress), started_at = ?, finished_at = ?, result_json = COALESCE(?, result_json) WHERE id = ?")
    .run(status, progress ?? null, started ?? null, finished ?? null, result === undefined ? null : JSON.stringify(result), id);
}

const leasedByOther = (m, owner, now) => !!m.lease_owner && m.lease_owner !== owner && Date.parse(m.lease_until || "") > now;
const setLease = (db, id, owner, now) => db.prepare("UPDATE job_meta SET lease_owner = ?, lease_until = ? WHERE job_id = ?").run(owner == null ? null : String(owner).slice(0, 80), owner == null ? null : iso(now + LEASE_MS), id);

/** Takes the job for one runner; null when it is finished or another runner holds a live lease. @param {any} db @param {string} id @param {string} owner @param {number} [now] */
export function claimJob(db, id, owner, now = Date.now()) {
  reapStale(db, now);
  const job = getJob(db, id);
  if (!job || FINAL.has(job.status) || leasedByOther(ensureMeta(db, id), owner, now)) return null;
  setLease(db, id, owner, now);
  db.prepare("UPDATE job_meta SET updated_at = ? WHERE job_id = ?").run(iso(now), id);
  return queueView(db, id, now);
}
/** "I am still on it": renews the lease and says whether to stop. @param {any} db @param {string} id @param {string} owner @param {number} [now] */
export function heartbeat(db, id, owner, now = Date.now()) {
  const job = getJob(db, id);
  if (!job) return null;
  const m = ensureMeta(db, id);
  if (FINAL.has(job.status) || leasedByOther(m, owner, now)) return { ok: false, lease_lost: true, status: job.status, stop_requested: !!m.stop_requested };
  setLease(db, id, owner, now);
  db.prepare("UPDATE job_meta SET updated_at = ? WHERE job_id = ?").run(iso(now), id);
  return { ok: true, status: job.status, stop_requested: !!m.stop_requested, lease_until: iso(now + LEASE_MS) };
}
/** The runner gives a job back (page closing): pending again, due now, no try used up, checkpoint kept. @param {any} db @param {string} id @param {string} owner @param {number} [now] */
export function requeue(db, id, owner, now = Date.now()) {
  const job = getJob(db, id);
  if (!job) return null;
  const m = ensureMeta(db, id);
  if (FINAL.has(job.status) || leasedByOther(m, owner, now)) return queueView(db, id, now);
  if (job.status === "running") {
    setStatus(db, id, { status: m.stop_requested ? "stopped" : "pending", progress: "waiting to resume", started: job.started_at, finished: m.stop_requested ? iso(now) : null });
    db.prepare("UPDATE job_meta SET attempts = MAX(1, attempts - 1), next_run_at = ?, updated_at = ? WHERE job_id = ?").run(m.stop_requested ? null : iso(now), iso(now), id);
  }
  setLease(db, id, null, now);
  return queueView(db, id, now);
}

/**
 * One report from the extension (POST /api/jobs/:id): { status?, progress?, done?, total?, result?, checkpoint? }.
 * A job in a final state (done, failed, stopped) takes no more reports, so a late post cannot bring a stopped job back.
 * @param {any} db @param {string} id @param {any} body @param {number} [now]
 */
export function applyUpdate(db, id, body, now = Date.now()) {
  const job = getJob(db, id);
  if (!job) return null;
  const b = body && typeof body === "object" ? body : {};
  const m = ensureMeta(db, id);
  if (FINAL.has(job.status)) return queueView(db, id, now);
  // a report from someone else than the live lease holder is ignored (a report without an owner is from an older extension and counts)
  if (b.owner && leasedByOther(m, b.owner, now)) return { ...queueView(db, id, now), lease_lost: true };
  if (b.owner) setLease(db, id, b.owner, now);
  const at = iso(now);
  const text = b.progress == null ? null : String(b.progress).slice(0, 500);
  // numbers: given by the extension, else read from the text; a new phase (another total, or fewer done) restarts the speed measure
  let done = m.done, total = m.total, phaseAt = m.phase_at, phaseDone0 = m.phase_done0;
  const given = Number.isFinite(Number(b.done)) && Number(b.total) > 0 ? { done: Math.max(0, Math.floor(Number(b.done))), total: Math.floor(Number(b.total)) } : null;
  const c = given ?? progressCounts(text);
  if (c && c.done <= c.total) {
    if (c.total !== m.total || m.done == null || c.done < m.done) { phaseAt = m.updated_at ? Date.parse(m.updated_at) : (job.started_at ? Date.parse(job.started_at) : now); phaseDone0 = Math.max(0, c.done - 1); }
    done = c.done; total = c.total;
  }
  let status = ["running", "done", "failed"].includes(b.status) ? b.status : null;
  let attempts = m.attempts, nextRun = m.next_run_at, lastError = m.last_error, finished = job.finished_at, started = job.started_at, result = b.result;
  let finalStatus = status ?? job.status;
  if (status === "running") {
    if (job.status !== "running") attempts += 1;
    started = started ?? at; nextRun = null; finalStatus = "running";
  } else if (status === "done") {
    finalStatus = m.stop_requested ? "stopped" : "done"; finished = at; nextRun = null; done = finalStatus === "done" && total ? total : done;
  } else if (status === "failed") {
    const err = String(result?.error ?? "failed").slice(0, 500);
    lastError = err;
    if (!m.stop_requested && attempts < m.max_attempts && !FATAL.test(err)) {
      finalStatus = "pending"; nextRun = iso(now + backoffSeconds(attempts) * 1000);
      result = { ...(result || {}), error: err, will_retry: true, retry_at: nextRun };
    } else { finalStatus = m.stop_requested ? "stopped" : "failed"; finished = at; nextRun = null; }
  }
  setStatus(db, id, { status: finalStatus, progress: finalStatus === "pending" ? "waiting to retry" : text, started, finished, result });
  const state = b.checkpoint && typeof b.checkpoint === "object" ? JSON.stringify(b.checkpoint) : null;
  db.prepare("UPDATE job_meta SET attempts = ?, next_run_at = ?, last_error = ?, done = ?, total = ?, updated_at = ?, phase_at = ?, phase_done0 = ?, state_json = COALESCE(?, state_json) WHERE job_id = ?")
    .run(attempts, nextRun, lastError, done, total, at, phaseAt, phaseDone0, state && state.length <= STATE_MAX ? state : null, id);
  return queueView(db, id, now);
}

/** The Stop button: a pending job stops now; a running one is asked to stop and keeps what it read. Final jobs are left alone. @param {any} db @param {string} id @param {number} [now] */
export function requestStop(db, id, now = Date.now()) {
  reapStale(db, now);
  const job = getJob(db, id);
  if (!job) return null;
  if (FINAL.has(job.status)) return queueView(db, id, now);
  ensureMeta(db, id);
  db.prepare("UPDATE job_meta SET stop_requested = 1, next_run_at = NULL, updated_at = ? WHERE job_id = ?").run(iso(now), id);
  if (job.status === "pending") setStatus(db, id, { status: "stopped", progress: "stopped before it started", started: job.started_at, finished: iso(now) });
  return queueView(db, id, now);
}

/** The Retry button: a failed or stopped job goes back to pending, due now, with a fresh set of attempts (its checkpoint is kept, so it resumes). @param {any} db @param {string} id @param {number} [now] */
export function requestRetry(db, id, now = Date.now()) {
  reapStale(db, now);
  const job = getJob(db, id);
  if (!job) return null;
  if (job.status !== "failed" && job.status !== "stopped") return queueView(db, id, now);
  ensureMeta(db, id);
  db.prepare("UPDATE job_meta SET attempts = 0, stop_requested = 0, next_run_at = ?, last_error = NULL, updated_at = ? WHERE job_id = ?").run(iso(now), iso(now), id);
  setStatus(db, id, { status: "pending", progress: "waiting to run", started: job.started_at, finished: null });
  db.prepare("UPDATE jobs SET finished_at = NULL WHERE id = ?").run(id);
  return queueView(db, id, now);
}

/**
 * A retry that is due and belongs on this site, claimed for the caller (it becomes running at once, so two open tabs never run it twice).
 * `hostOf(job)` gives the host the job must run on. Only jobs that already failed once are picked: a first run is started by opening its page.
 * @param {any} db @param {string} host @param {(job: any) => string|null} hostOf @param {number} [now]
 */
export function claimRetry(db, host, hostOf, now = Date.now(), owner = null) {
  reapStale(db, now);
  const rows = db.prepare("SELECT j.id FROM jobs j JOIN job_meta m ON m.job_id = j.id WHERE j.status = 'pending' AND m.attempts > 0 AND m.stop_requested = 0 AND m.next_run_at IS NOT NULL AND m.next_run_at <= ? ORDER BY m.next_run_at LIMIT 20").all(iso(now));
  for (const r of rows) {
    const job = getJob(db, r.id);
    if (!job || hostOf(job) !== host) continue;
    applyUpdate(db, r.id, { status: "running", progress: "retrying", owner }, now);
    return queueView(db, r.id, now);
  }
  return null;
}

/** The ids (of the given ones) whose item details (base stats) the hub does not hold yet from cozy.markets. @param {any} db @param {number[]} ids @param {(db: any, name: string, id: number) => string} keyOf */
export function missingDetail(db, ids, keyOf) {
  const nameQ = db.prepare("SELECT name FROM items WHERE id = ?"), haveQ = db.prepare("SELECT 1 AS x FROM item_stats WHERE name_key = ? AND source = 'cozy.markets' LIMIT 1");
  const out = [];
  for (const id of ids.slice(0, 20000)) {
    const name = nameQ.get(id)?.name;
    if (!name || !haveQ.get(keyOf(db, name, id))) out.push(id);
  }
  return out;
}
