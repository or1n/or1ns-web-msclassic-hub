// The extra fields of the vitals push (/api/vitals/state): the map the page read and the session state, so MWatch can use them in triggers. Pure.
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v, hi) => (v !== null && v !== "" && v !== undefined && Number.isFinite(Number(v)) ? Math.max(0, Math.min(hi, Number(v))) : null);
/** { name, confidence 0..1 } or null; the name is plain text (no control characters, at most 80). */
export function sanitizeMap(m) {
  if (!isObj(m)) return null;
  const name = String(m.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  if (!name) return null;
  const c = num(m.confidence, 1);
  return { name, confidence: c == null ? null : Math.round(c * 1000) / 1000 };
}
/** { state: running|paused|stopped, startedAt (epoch ms) | null, elapsedMs } or null. */
export function sanitizeSession(s) {
  if (!isObj(s)) return null;
  const state = ["running", "paused", "stopped"].includes(s.state) ? s.state : "stopped";
  return { state, startedAt: num(s.startedAt, 1e14), elapsedMs: num(s.elapsedMs, 1e12) ?? 0 };
}
