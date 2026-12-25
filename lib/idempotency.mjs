// Idempotency-Key for writes: the same key with the same body replays the stored answer, the same key with another body is refused (422).
// Only 2xx answers are kept, for 14 days, so a failed write can be tried again.
import { createHash } from "node:crypto";

export const KEY_RE = /^[A-Za-z0-9_-]{8,80}$/;
const KEEP_MS = 14 * 864e5, MAX_RESPONSE = 64 * 1024;
const running = new WeakMap();   // db -> keys being written now

export function createIdempotency(db) {
  const has = () => db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'ingest_keys'").get() != null;
  let ready = has(), purged = 0;
  const busy = running.get(db) ?? new Set(); running.set(db, busy);
  return {
    /** -> { replay: { status, body } } | { refuse: { status, error } } | { token } (token null: no key to honour). */
    begin(key, path, rawBody) {
      if (!key || !ready) return { token: null };
      if (!KEY_RE.test(key)) return { refuse: { status: 400, error: "bad Idempotency-Key" } };
      const sha = createHash("sha256").update(path + "\n").update(rawBody || "").digest("hex");
      const old = db.prepare("SELECT sha, status, response FROM ingest_keys WHERE key = ?").get(key);
      if (old) return old.sha === sha ? { replay: { status: old.status, body: JSON.parse(old.response) } } : { refuse: { status: 422, error: "Idempotency-Key was used with another body" } };
      if (busy.has(key)) return { refuse: { status: 409, error: "this request is still being written" } };
      busy.add(key);
      return { token: { key, sha, path } };
    },
    /** Called with every answer of a request that has a token. */
    finish(token, status, body, now = Date.now()) {
      busy.delete(token.key);
      if (status < 200 || status >= 300) return;
      let text = JSON.stringify(body ?? {});
      if (text.length > MAX_RESPONSE) text = JSON.stringify({ ok: true, replayed: true });
      db.prepare("INSERT OR IGNORE INTO ingest_keys (key, path, sha, status, response, at) VALUES (?, ?, ?, ?, ?, ?)").run(token.key, token.path, token.sha, status, text, new Date(now).toISOString());
      if (now - purged > 3600e3) { purged = now; db.prepare("DELETE FROM ingest_keys WHERE at < ?").run(new Date(now - KEEP_MS).toISOString()); }
    },
  };
}
