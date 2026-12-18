// Map name (W4): correct a read title against the game's map list and keep the time spent per map. Pure.
// The title is text the game draws with a system font (the extract has the minimap pictures, not that font), so the reader hands over
// a rough string and this finds the real map. Uncertain reads are refused (null), never guessed.

const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Edit distance between two short strings. */
export function distance(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Builds the lookup once from maps.json rows ({ id, name, street }). */
export function indexMaps(maps) { return maps.map((m) => ({ id: m.id, name: m.name, street: m.street || "", key: norm(m.name) })).filter((m) => m.key); }

/**
 * The best map for a read title. A map matches when the edit distance is at most 20 % of its length (and at least 2 characters better
 * than the next candidate when two maps share a name). Returns { id, name, street, score } or null.
 */
export function matchMap(read, index) {
  const q = norm(read); if (q.length < 3) return null;
  let best = null, second = Infinity;
  for (const m of index) {
    const d = distance(q, m.key), lim = Math.floor(Math.max(q.length, m.key.length) * 0.2);
    if (d > lim) continue;
    if (!best || d < best.d) { if (best) second = Math.min(second, best.d); best = { d, m }; } else second = Math.min(second, d);
  }
  if (!best) return null;
  // two different maps with the very same name (e.g. "Hidden Street") cannot be told apart by the title alone
  if (best.d === 0 && index.filter((m) => m.key === best.m.key).length > 1) return null;
  if (second - best.d < 1 && second !== Infinity && best.d > 0) return null;
  return { id: best.m.id, name: best.m.name, street: best.m.street, score: 1 - best.d / Math.max(q.length, 1) };
}

/** Keeps seconds per map. A map counts after it was read twice in a row (one stray misread does not move the clock). */
export function createMapClock() {
  const secs = new Map(); let current = null, pending = null, last = 0;
  return {
    /** @param {number|null} id  the matched map id, or null when nothing was read */
    push(id, now) {
      if (last && current != null) secs.set(current, (secs.get(current) || 0) + Math.min(10, (now - last) / 1000));
      last = now;
      if (id == null) return current;
      if (id === current) { pending = null; return current; }
      if (pending === id) { current = id; pending = null; } else pending = id;
      return current;
    },
    get current() { return current; },
    seconds() { return Object.fromEntries([...secs].map(([k, v]) => [k, Math.round(v)])); },
  };
}
