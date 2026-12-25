// What a rate-limit record must look like before it is stored: a known host, a path, a bounded wait, a readable time. One event per host, path and status
// within 5 s (several tabs see the same one). cleared_at is set when the site answers again.
import { MIN_GAP } from "./pace.mjs";

const HOSTS = Object.keys(MIN_GAP);
export const knownHost = (h) => HOSTS.some((k) => h === k || h.endsWith("." + k) || k === "www." + h);
const MAX_WAIT = 864e5;
const int = (v, max = 1e12) => (v != null && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Math.round(Number(v)) : null);
const text = (v, n = 40) => (v == null || v === "" ? null : String(v).slice(0, n));
/** Epoch ms or ISO text -> ISO, null when unreadable or implausible. */
const when = (v, now) => {
  const t = typeof v === "number" ? v : Date.parse(String(v ?? ""));
  return Number.isFinite(t) && t <= now + 5 * 60000 && t >= now - 864e5 ? new Date(t).toISOString() : null;
};

/** @returns {{ stored: boolean, why?: string, cleared?: number }} */
export function recordRateLimit(db, b, now = Date.now()) {
  const host = String(b.host || "").toLowerCase();
  if (!knownHost(host)) return { stored: false, why: "unknown host" };
  const at = new Date(now).toISOString();
  if (b.cleared_at != null) {
    const c = when(b.cleared_at, now) ?? at;
    const n = db.prepare("UPDATE rate_limits SET cleared_at = ? WHERE host = ? AND cleared_at IS NULL AND at <= ?").run(c, host, c).changes;
    if (b.kind == null && b.status == null && b.wait_ms == null) return { stored: false, cleared: Number(n) };
  }
  const path = String(b.path || "").split("?")[0].slice(0, 200);
  if (path && !path.startsWith("/")) return { stored: false, why: "bad path" };
  const status = text(b.status), t = when(b.at ?? b.hit_at, now) ?? at;
  const dup = db.prepare("SELECT 1 AS x FROM rate_limits WHERE host = ? AND at > ? AND at < ? AND IFNULL(path, '') = ? AND IFNULL(status, '') = ?")
    .get(host, new Date(Date.parse(t) - 5000).toISOString(), new Date(Date.parse(t) + 5000).toISOString(), path, status ?? "");
  if (dup) return { stored: false, why: "duplicate" };
  db.prepare(`INSERT INTO rate_limits (host, path, wait_ms, at, kind, status, sent_at, hit_at, gap_ms, in_flight, n10, n60, n600, n3600, retry_after_ms, src, epoch, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(host, path, int(b.wait_ms, MAX_WAIT), t, text(b.kind), status, when(b.sent_at, now), when(b.hit_at, now),
    int(b.gap_ms, MAX_WAIT), int(b.in_flight, 1000), int(b.n10), int(b.n60), int(b.n600), int(b.n3600), int(b.retry_after_ms, MAX_WAIT), text(b.src), int(b.epoch, 1e15), at);
  return { stored: true };
}
/** A good answer from the site closes its open limit events. Cheap: a look first, a write only when one is open. */
export function markCleared(db, host, now = Date.now()) {
  const before = new Date(now - 5000).toISOString();
  if (db.prepare("SELECT 1 AS x FROM rate_limits WHERE host = ? AND at < ? AND at > ? AND cleared_at IS NULL LIMIT 1").get(host, before, new Date(now - 864e5).toISOString())) {
    db.prepare("UPDATE rate_limits SET cleared_at = ? WHERE host = ? AND at < ? AND at > ? AND cleared_at IS NULL").run(new Date(now).toISOString(), host, before, new Date(now - 864e5).toISOString());
  }
}
