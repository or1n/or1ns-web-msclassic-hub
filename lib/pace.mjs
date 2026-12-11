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
// floor 1200 ms: at 150 ms (about 7 a second) cozy.markets' Cloudflare banned the extension for ~36 min (error 1015, Retry-After 2188)
export const PACE0 = { delay: 1500, floor: 1200, ceil: 30000, limitAt: null, limitAtTs: null, okRun: 0, okStep: 60, hits: 0, errors: 0, total: 0, statuses: {}, history: [] };

const note = (p, why, from) => { p.history = [...(p.history || []).slice(-29), { at: new Date().toISOString(), why, from, to: p.delay }]; };

export function freshPace(saved, now = Date.now(), forgetDays = 3) {
  const p = { ...PACE0, ...(saved || {}), statuses: { ...(saved?.statuses || {}) } }; p.floor = Math.max(PACE0.floor, p.floor || 0); p.okStep = Math.max(PACE0.okStep, p.okStep || 0);
  if (p.limitAt && p.limitAtTs) {
    const weeks = (now - Date.parse(p.limitAtTs)) / 864e5 - forgetDays;
    if (weeks > 0) p.limitAt = Math.max(p.floor, Math.round(p.limitAt * Math.pow(0.95, weeks / 7)));
  }
  p.delay = Math.max(p.floor, Math.min(p.ceil, p.limitAt ? Math.max(p.delay, Math.round(p.limitAt * 2)) : p.delay));
  return p;
}

/** kind: "ok" | "limit" | "error"; status: the HTTP status (for the counts). Returns a new pace. */
export function nextPace(pace, kind, status = null, now = Date.now()) {
  const p = { ...pace, statuses: { ...pace.statuses } }, from = p.delay;
  p.total++; if (status != null) p.statuses[status] = (p.statuses[status] || 0) + 1;
  if (kind === "ok") {
    p.okRun++;
    if (p.okRun >= p.okStep) {
      p.okRun = 0;
      const low = Math.max(p.floor, p.limitAt ? Math.round(p.limitAt * 2) : p.floor);   /* never back near the gap that got a slow-down */
      const d = Math.max(low, Math.round(p.delay * 0.9));
      if (d !== p.delay) { p.delay = d; note(p, `${p.okStep} good answers in a row: faster`, from); }
    }
  } else if (kind === "limit") {
    p.hits++; p.okRun = 0;
    p.limitAt = Math.max(p.delay, p.limitAt && now - Date.parse(p.limitAtTs || 0) < 3600e3 ? p.limitAt : 0); p.limitAtTs = new Date(now).toISOString();
    p.delay = Math.min(p.ceil, Math.max(p.delay * 2, Math.round(p.limitAt * 1.5)));
    note(p, `site said slow down (${status ?? "challenge"})`, from);
  } else {
    p.errors++; p.okRun = 0;
    p.delay = Math.min(p.ceil, Math.round(p.delay * 1.5));
    note(p, `no answer${status ? " (" + status + ")" : ""}`, from);
  }
  return p;
}
