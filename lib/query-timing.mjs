// B10: time every SQL query. Slow ones (over a threshold) are logged by shape (literals and numbers replaced by ?, so no values reach the log)
// and the slowest few are kept in a small rolling list that /ready (and so the doctor) can show.
const SLOW_MS = 100, KEEP = 10, MAX_SHAPES = 200;

/** The query with quoted text and numbers replaced by ?, spaces collapsed, cut to 160 characters. @param {string} sql */
export function queryShape(sql) {
  return String(sql).replace(/'(?:[^']|'')*'/g, "?").replace(/"(?:[^"]|"")*"/g, (m) => (/^"[A-Za-z_][A-Za-z0-9_]*"$/.test(m) ? m : "?"))
    .replace(/\b\d+(?:\.\d+)?\b/g, "?").replace(/\(\s*\?(?:\s*,\s*\?)+\s*\)/g, "(?...)").replace(/\s+/g, " ").trim().slice(0, 160);
}

/** @param {{ thresholdMs?: number, keep?: number, onSlow?: (shape: string, ms: number) => void }} [o] */
export function createQueryTimer({ thresholdMs = SLOW_MS, keep = KEEP, onSlow = undefined } = {}) {
  /** @type {Map<string, { shape: string, max_ms: number, last_ms: number, count: number, total_ms: number, at: string }>} */
  const shapes = new Map();
  let queries = 0, slow = 0;
  const api = /** @type {any} */ ({
    thresholdMs, onSlow,
    /** @param {string} sql @param {number} ms */
    record(sql, ms) {
      queries++;
      if (ms < thresholdMs) return;
      slow++;
      const shape = queryShape(sql), at = new Date().toISOString();
      const e = shapes.get(shape) || { shape, max_ms: 0, last_ms: 0, count: 0, total_ms: 0, at };
      e.count++; e.total_ms += ms; e.last_ms = +ms.toFixed(1); e.max_ms = Math.max(e.max_ms, +ms.toFixed(1)); e.at = at;
      shapes.set(shape, e);
      if (shapes.size > MAX_SHAPES) { const least = [...shapes.values()].sort((a, b) => a.max_ms - b.max_ms)[0]; shapes.delete(least.shape); }
      try { api.onSlow?.(shape, ms); } catch { /* logging must never break a query */ }
    },
    /** The slowest query shapes seen, worst first. */
    top() { return [...shapes.values()].sort((a, b) => b.max_ms - a.max_ms).slice(0, keep).map((e) => ({ shape: e.shape, max_ms: e.max_ms, last_ms: e.last_ms, count: e.count, avg_ms: +(e.total_ms / e.count).toFixed(1), at: e.at })); },
    summary() { return { queries, slow, threshold_ms: thresholdMs, top: api.top() }; },
    /** Wrap db.prepare and db.exec so every run, get, all and exec is timed. Returns db. @template {any} D @param {D} db */
    instrument(db) {
      const d = /** @type {any} */ (db);
      if (d.__timed) return db;
      const prepare = d.prepare.bind(d), exec = d.exec.bind(d);
      d.prepare = (/** @type {string} */ sql) => {
        const st = prepare(sql);
        for (const m of ["run", "get", "all"]) {
          const f = st[m].bind(st);
          st[m] = (/** @type {any[]} */ ...a) => { const t = performance.now(); try { return f(...a); } finally { api.record(sql, performance.now() - t); } };
        }
        return st;
      };
      d.exec = (/** @type {string} */ sql) => { const t = performance.now(); try { return exec(sql); } finally { api.record(sql, performance.now() - t); } };
      d.__timed = true;
      return db;
    },
  });
  return api;
}

/** The hub's one timer. server.mjs points onSlow at the suite log once the suite exists. */
export const queryTimer = createQueryTimer();
