// A job that many events ask for but that only needs to run once after they stop (B10): the extension can post dozens of captures in a minute, and the
// "rebuild the readable pages" and "file the meso.watch sales" passes each scan every capture ever saved, so running them once per capture blocked the hub for
// tens of seconds. trigger() asks for a run; the run happens `wait` ms after the LAST ask, or at the latest `maxWait` ms after the first ask. A run never overlaps itself.
/** @param {() => any} fn @param {{ wait?: number, maxWait?: number, onDone?: (ms: number, err?: any) => void }} [o] */
export function createDebounced(fn, { wait = 15000, maxWait = 120000, onDone = () => {} } = {}) {
  let timer = null, first = 0, running = false, again = false;
  const run = async () => {
    timer = null; first = 0;
    if (running) { again = true; return; }
    running = true; const t0 = performance.now();
    try { await fn(); onDone(Math.round(performance.now() - t0)); } catch (e) { onDone(Math.round(performance.now() - t0), e); }
    running = false;
    if (again) { again = false; trigger(); }
  };
  function trigger() {
    const now = Date.now(); if (!first) first = now;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(wait, first + maxWait - now)));
    timer.unref?.();
  }
  return { trigger, pending: () => timer !== null || running };
}
