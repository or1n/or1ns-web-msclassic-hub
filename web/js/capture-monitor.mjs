// Watches the capture and the page once a second and lets shared/js/perf-governor.mjs pick the reading rate (10 floor, up to 20),
// then publishes it through parse-rate-store.mjs, which every reader already follows. Measures: frames the share delivered, ms to
// process one read, event-loop lag, CPU pressure, tab visibility and battery saver.
import { createRateMeter, createLagProbe, observePressure, batterySaver } from "/shared/js/capture-pipeline.mjs";
import { decide, initialState, summarize, statusLine, hiddenWarning, FLOOR_FPS } from "/shared/js/perf-governor.mjs";
import { clampFps } from "/formulas/overlay-config.mjs";
import { effectiveFps } from "/formulas/parse-rate.mjs";
import { setFps, setShed } from "/hub/js/parse-rate-store.mjs";

/** @param {{ frames: () => number, readMs: () => number | null }} src frames: running count of delivered frames; readMs: ms one read takes */
export function startCaptureMonitor({ frames, readMs }) {
  let setting = 0, st = initialState(FLOOR_FPS), last = frames(), pressure = /** @type {string | null} */ (null), saver = false, dropped = 0;
  const meter = createRateMeter(2000), lag = createLagProbe(100), procs = /** @type {number[]} */ ([]);
  let info = { capFps: NaN, readFps: FLOOR_FPS, procMs: NaN, dropped: 0, pressure, reason: "starting", warn: "", log: /** @type {string[]} */ ([]) };
  const stopP = observePressure((s) => { pressure = s; });
  const sub = () => batterySaver().then((b) => { saver = b; });
  sub(); const bat = setInterval(sub, 30_000);
  const timer = setInterval(() => {
    const now = performance.now(), f = frames(); for (let i = last; i < f; i++) meter.mark(now); last = f;
    const ms = readMs(); if (typeof ms === "number") { procs.push(ms); if (procs.length > 30) procs.shift(); }
    const p = summarize(procs), hidden = document.hidden;
    const d = decide(st, { procMs: p.p95, lagMs: lag.take(), pressure, hidden, saver, setting }, Math.round(now / 1000));
    st = d.state; const fps = effectiveFps(setting, d.fps);
    setFps(fps); setShed(setting ? 0 : d.shed);
    if (d.reason.startsWith("lower")) dropped++;
    info = { capFps: meter.fps(now), readFps: fps, procMs: p.p95 || NaN, dropped, pressure, reason: d.reason, warn: hiddenWarning(hidden), log: st.log };
  }, 1000);
  return {
    /** 0 automatic, or a manual 10 to 30 (anything else is automatic) */
    setSetting(/** @type {any} */ v) { setting = clampFps(v); if (setting) { setFps(setting); setShed(0); } },
    status: () => info, line: () => statusLine(info),
    stop() { clearInterval(timer); clearInterval(bat); lag.stop(); stopP(); },
  };
}
