// What the EXP of a character does over time: gained, EXP an hour, time to the next level. Pure: the page feeds it each reading, it returns numbers.
//
// The game shows the EXP bar as "cur[12.34%]": the EXP of this level and how far through it you are. The size of the level is therefore known from the reading itself
// (cur / (pct / 100)), so no level table is needed, and a level-up is seen when the percent falls back.
//
//   const t = createTracker();           // once; t.restore(saved) to go on after a reload
//   t.push({ t: Date.now(), exp, pct }); // each reading
//   t.stats(Date.now());                 // { gained, perHour, perHourSession, remaining, etaMs, levelUps, ... }

/** @typedef {{ t: number, exp: number, pct: number }} Reading */

const MIN_RATE_MS = 20_000;                  // a rate needs at least this much time behind it
const SPIKE = 25;                            // a jump of more than this many percent in one step is read twice before it is believed

export function createTracker({ windowMs = 0, maxSamples = 4000 } = {}) {
  let s = fresh();
  function fresh() { return { startT: null, last: null, total: null, totals: [], gained: 0, lost: 0, levelUps: 0, samples: [], pending: null, rejected: 0 }; }

  /** The size of this level from a reading: EXP of the level divided by how far through it you are (needs a percent that is not tiny). */
  const sizeOf = (r) => (r.pct >= 0.5 ? r.exp / (r.pct / 100) : null);
  const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };

  /** Is this reading consistent with the level size known so far (a misread digit shows up as a percent that does not fit the EXP)? */
  function fits(r) {
    if (s.total == null || r.pct < 0.5) return true;
    return Math.abs((r.exp / s.total) * 100 - r.pct) <= 0.6;
  }

  /** Feed a reading. Returns what it was taken as: "first", "same", "gain", "level-up", "loss", "waiting" (a big jump waits for a second reading) or "rejected". */
  function push(r) {
    if (!Number.isFinite(r.exp) || !Number.isFinite(r.pct) || r.pct < 0 || r.pct > 100) { s.rejected++; return "rejected"; }
    if (!s.last) { accept(r); s.startT = r.t; s.samples.push({ t: r.t, g: 0 }); return "first"; }
    if (!fits(r)) { s.rejected++; return "rejected"; }
    const L = s.last, dPct = r.pct - L.pct;
    // a sudden big change must be seen twice in a row (one bad read of the bar must not move the totals)
    if (Math.abs(dPct) > SPIKE && !(r.pct < 20 && L.pct > 80)) {
      if (s.pending && Math.abs(s.pending.exp - r.exp) <= Math.max(1, r.exp * 0.001)) { s.pending = null; } else { s.pending = r; return "waiting"; }
    } else s.pending = null;
    if (r.exp === L.exp && r.pct === L.pct) { s.last = { ...r }; return "same"; }
    let kind;
    if (r.exp >= L.exp && dPct >= -0.05) { s.gained += r.exp - L.exp; kind = "gain"; }
    else if (L.pct > 60 && r.pct < 40 && s.total) {   // the bar fell back to the start: a level-up. What was left of the old level, plus what is in the new one
      s.gained += Math.max(0, s.total - L.exp) + r.exp; s.levelUps++; s.total = null; s.totals = []; kind = "level-up";
    } else { s.lost += L.exp - r.exp; kind = "loss"; }   // dying, or a reading that went back: EXP is not gained
    accept(r);
    s.samples.push({ t: r.t, g: s.gained }); if (s.samples.length > maxSamples) s.samples.splice(0, s.samples.length - maxSamples);
    return kind;
  }

  function accept(r) {
    s.last = { ...r };
    const z = sizeOf(r); if (z) { s.totals.push(z); if (s.totals.length > 12) s.totals.shift(); s.total = median(s.totals); }
  }

  /** Gained EXP at or before time t (the samples are a step function: EXP only changes when a monster dies). */
  function gainedAt(t) { let g = 0; for (const p of s.samples) { if (p.t <= t) g = p.g; else break; } return g; }

  /** Numbers for the page at time `now`. perHour is over the last `windowMs`; perHourSession over everything since the start. null while there is too little to say. */
  function stats(now) {
    if (!s.last) return empty();
    const elapsed = now - s.startT, from = windowMs > 0 ? Math.max(s.startT, now - windowMs) : s.startT, span = now - from;
    const perHour = span >= MIN_RATE_MS ? ((s.gained - gainedAt(from)) / span) * 3_600_000 : null;
    const perHourSession = elapsed >= MIN_RATE_MS ? (s.gained / elapsed) * 3_600_000 : null;
    const remaining = s.total ? Math.max(0, s.total - s.last.exp) : null;
    const rate = perHour ?? perHourSession, etaMs = remaining != null && rate > 0 ? (remaining / rate) * 3_600_000 : null;
    return { exp: s.last.exp, pct: s.last.pct, levelSize: s.total ? Math.round(s.total) : null, remaining: remaining != null ? Math.round(remaining) : null,
      gained: s.gained, lost: s.lost, levelUps: s.levelUps, elapsedMs: elapsed, perHour, perHourSession, etaMs, etaAt: etaMs != null ? now + etaMs : null, rejected: s.rejected };
  }
  const empty = () => ({ exp: null, pct: null, levelSize: null, remaining: null, gained: 0, lost: 0, levelUps: 0, elapsedMs: 0, perHour: null, perHourSession: null, etaMs: null, etaAt: null, rejected: s.rejected });

  /** The gained EXP over time for a chart: [{ t, g }], thinned to at most `n` points. */
  function series(n = 240) { const a = s.samples; if (a.length <= n) return a.slice(); const step = a.length / n, out = []; for (let i = 0; i < n; i++) out.push(a[Math.floor(i * step)]); out.push(a[a.length - 1]); return out; }

  return { push, stats, series, setWindow(ms) { windowMs = ms; }, reset() { s = fresh(); }, snapshot: () => JSON.parse(JSON.stringify(s)), restore(v) { if (v && v.samples) s = { ...fresh(), ...v }; } };
}

/** 4,300,000 -> "4.3 M", 12,345 -> "12.3 k": the rate of EXP an hour, short. */
export function short(n) {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n); if (a >= 1e9) return (n / 1e9).toFixed(2) + " B"; if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2) + " M"; if (a >= 1e4) return (n / 1e3).toFixed(1) + " k"; return Math.round(n).toLocaleString("en-US");
}

/** 5,400,000 ms -> "1 h 30 min", 125,000 -> "2 min 5 s", null -> "—". */
export function duration(ms) {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return `${d} d ${h} h`; if (h) return `${h} h ${m} min`; if (m) return `${m} min ${sec} s`; return `${sec} s`;
}
