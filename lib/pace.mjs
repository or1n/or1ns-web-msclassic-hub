// How fast the extension may ask a site for data, learned from what the site answers. Pure.
//
// The pace is the gap between two requests. Each answer moves it:
//   ok            after `okStep` good answers in a row the gap shrinks 15%, but never below 1.25 × the gap that last got a 429
//                 (`limitAt`), and never below `floor`
//   slow down     429 / 503 / a 403 bot check / an HTML challenge where JSON was expected: `limitAt` becomes the gap that was too fast,
//                 the gap doubles (at least 1.5 × limitAt), the good run starts over
//   no answer     network error: the gap grows by half
// A limit learned long ago is trusted less: after `forgetDays` it is lowered 10% a week, so the extension tries a bit faster again.
// Every change keeps a short history (why, from, to), which the logs show.
// Each site starts at its own gap and finds its own limit: after a run of good answers it tries 4% faster, a slow-down puts it
// 30% slower (a block, 60%), and it never goes back under 1.1 x the gap that last got one. cozy.markets: blocked for ~36 min
// (Cloudflare 1015) after running at 150 ms.
export const HOLD_MS = 2 * 3600e3;   // no speeding up for this long after a block
// Policy since 2026-12-16 (you asked that the extension never gets a wait again): the pace is no longer a search for the site's limit. Every site has a MINIMUM gap
// that is always kept, and a slow-down answer is followed by a gap of at least SAFETY x the gap that triggered it, never closer afterwards. cozy.markets had been probed down to
// 97 ms and kept running into 429s and a 19 minute ban.
// Set from the logs: cozy.markets ran for hours at 97-120 ms and its one 429 came at 88 ms; meso.watch took 132,000 requests with no limit; meowdb answered "blocked" at 1000 ms.
export const MIN_GAP = { "cozy.markets": 100, "meowdb.com": 250, "meso.watch": 250, "classicrank.com": 800, "cdn.meowdb.com": 100, "henesys.gg": 800, "kerning.gg": 800, "www.g2g.com": 800, "www.nexon.com": 1000, "msclassicfashion.com": 800 };
export const BLOCK_MARGIN = 2 * 10;   // a gap that got a block is never used again: the pace stays at least this much above the highest one
export const DEFAULT_MIN = 600, STEP = 10;   // it finds the limit in steps of 10 ms: 10 ms faster after each run of good answers, 20 ms (a block: 30) slower than the gap that failed
export const minGap = (host) => MIN_GAP[host] ?? DEFAULT_MIN;
export const START = { "cozy.markets": 150, "meowdb.com": 300, "meso.watch": 300 };
// The extension keeps the real brakes (its pacer.js); this is the hub's record of the pace. What a limit taught is forgotten within hours.
export const FORGET_MS = 6 * 3600e3, BLOCK_FORGET_MS = 24 * 3600e3, QUOTA_CAP = 5000, VERSION = 2;
// parallel: how many requests may be in flight at once. It starts at 2, drops by one when a slow-down answer came while more than one was in flight,
// and rises by one after PAR_STEP clean answers at the current cap (never above PAR_MAX). avgMs is the site's average answer time (moving average).
export const PAR_START = 2, PAR_MAX = 6, PAR_STEP = 300;
export const PACE0 = { v: VERSION, delay: 500, floor: 80, ceil: 30000, limitAt: null, limitAtTs: null, okRun: 0, okStep: 60, hits: 0, errors: 0, total: 0, statuses: {}, history: [], parallelCap: PAR_START, capRun: 0, avgMs: null };

const note = (p, why, from) => { p.history = [...(p.history || []).slice(-29), { at: new Date().toISOString(), why, from, to: p.delay }]; };

export function freshPace(saved, now = Date.now(), host = null) {
  // a record saved by an older version (pace.json): its learned gaps (22 to 56 s) are dropped, the counts stay
  const old = saved && saved.v !== VERSION && saved.total !== undefined;
  const kept = old ? { total: saved.total, hits: saved.hits, errors: saved.errors, statuses: saved.statuses, banUntil: saved.banUntil, avgMs: saved.avgMs } : saved;
  const p = { ...PACE0, ...(host && START[host] && (!saved || old) ? { delay: START[host] } : {}), ...(kept || {}), v: VERSION, statuses: { ...(saved?.statuses || {}) } }; p.floor = minGap(host); p.okStep = PACE0.okStep;
  if (p.limitAt && !(now - Date.parse(p.limitAtTs) < FORGET_MS)) { p.delay = Math.min(p.delay, START[host] ?? DEFAULT_MIN); p.limitAt = null; p.limitAtTs = null; }
  if (p.quotaMs && !(now < p.quotaUntil)) { p.delay = Math.min(p.delay, START[host] ?? DEFAULT_MIN); delete p.quotaMs; delete p.quotaUntil; }
  if (p.blockAt && !(now - Date.parse(p.blockTs) < BLOCK_FORGET_MS)) { p.blockAt = null; p.blockBase = null; }
  p.delay = Math.max(p.floor, Math.min(p.ceil, Math.max(p.delay, p.quotaMs || 0, p.limitAt ? p.limitAt + STEP : 0, p.blockAt ? p.blockAt + BLOCK_MARGIN : 0)));
  return p;
}

/** kind: "ok" | "limit" | "error"; status: the HTTP status (for the counts). Returns a new pace. */
// waitMs: how long the site said to wait (Retry-After). A wait of a minute or more is a ban: while it runs, more slow-down answers
// are the ban itself, not the speed, so they change nothing (they used to push cozy.markets from 0.8 s to 10 s).
export function nextPace(pace, kind, status = null, now = Date.now(), waitMs = 0, extra = {}) {
  const p = { ...pace, statuses: { ...pace.statuses } }, from = p.delay;
  if (Number.isFinite(extra.ms) && extra.ms >= 0) p.avgMs = p.avgMs == null ? Math.round(extra.ms) : Math.round(p.avgMs * 0.9 + extra.ms * 0.1);
  const par = Math.max(1, Math.min(PAR_MAX, Math.round(Number(extra.parallel) || 1))), fromCap = p.parallelCap ?? PAR_START;
  p.parallelCap = fromCap;
  p.total++; if (status != null) p.statuses[status] = (p.statuses[status] || 0) + 1;
  if (kind !== "ok" && p.banUntil && now < Date.parse(p.banUntil)) return p;
  // an hour-long wait is a quota (requests per window), not a too-small gap: remember how many answers fit before it hit and never go faster than the window allows
  if (kind === "limit" && waitMs >= 600000 && (p.quotaRun || 0) >= 50) { p.quotaMs = Math.min(QUOTA_CAP, Math.ceil(waitMs / (p.quotaRun * 0.8))); p.quotaUntil = now + FORGET_MS; note(p, `hour-long wait after ${p.quotaRun} answers: keep at least ${p.quotaMs} ms between requests`, from); }
  if (kind === "limit" && waitMs >= 60000) p.quotaRun = 0;
  if (kind === "limit" && waitMs >= 60000) p.banUntil = new Date(now + waitMs).toISOString();
  if (kind === "ok") {
    if (par >= p.parallelCap && ++p.capRun >= PAR_STEP && p.parallelCap < PAR_MAX && !(p.blockTs && now - Date.parse(p.blockTs) < HOLD_MS)) { p.parallelCap++; p.capRun = 0; note(p, `${PAR_STEP} good answers at ${par} in flight: allow ${p.parallelCap} at once`, from); }
    p.okRun++; p.quotaRun = (p.quotaRun || 0) + 1;
    // after a block it holds its speed for 30 minutes: cozy.markets blocked at 290, 321, 436, 643 and 874 ms in a row when it sped up
    // again after a minute, so the gap alone is not what it counts
    const calm = p.blockTs && now - Date.parse(p.blockTs) < HOLD_MS;
    if (p.okRun >= p.okStep && calm) p.okRun = 0;
    if (p.okRun >= p.okStep) {
      p.okRun = 0;
      const low = Math.max(p.floor, p.quotaMs || 0, p.limitAt ? p.limitAt + STEP : p.floor, p.blockAt ? p.blockAt + BLOCK_MARGIN : 0);   /* never closer than one step to the gap that last got a slow-down */
      const d = Math.max(low, p.delay - STEP);
      if (d !== p.delay) { p.delay = d; note(p, `${p.okStep} good answers in a row: faster`, from); }
    }
  } else if (kind === "limit") {
    p.hits++; p.okRun = 0; p.capRun = 0;
    if (par > 1) { p.parallelCap = Math.max(1, Math.min(p.parallelCap, par - 1)); note(p, `slow-down with ${par} in flight: allow ${p.parallelCap} at once`, from); }
    p.limitAt = p.delay;   /* the gap that was too fast just now */ p.limitAtTs = new Date(now).toISOString();
    if (status === "blocked" || status === "challenge" || status === 403 || status === "403") { p.blockTs = new Date(now).toISOString(); p.blockAt = Math.max(p.blockAt || 0, from); p.blockBase = p.blockAt; /* not gone back to for a day */ }
    p.delay = Math.min(p.ceil, Math.max(p.floor, p.quotaMs || 0, p.limitAt + STEP * (status === "blocked" || status === "challenge" ? 3 : 2)));
    note(p, `site said slow down (${status ?? "challenge"})`, from);
  } else {
    p.errors++; p.okRun = 0;
    p.delay = Math.min(p.ceil, Math.round(p.delay * 1.5));
    note(p, `no answer${status ? " (" + status + ")" : ""}`, from);
  }
  return p;
}
