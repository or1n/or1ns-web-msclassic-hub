// Map reader (M11): the current map from the minimap panel in the shared game window picture. No game memory, no injection: pixels only.
// The page's capture hands over the whole window once per tick (`getFrame`, e.g. capture.full()); this crops the top-left part, a worker finds
// the panel (cached after the first hit), reads the two-line title and compares the picture with the extract's map sprites.
//   const mr = createMapReader({ getFrame: () => cap.full(), onChange: (m) => ... }); await mr.start();
//   mr.current -> { id, name, street, confidence } | null
// A new map counts after two equal reads in a row (one stray misread never switches the map). Uncertain reads are null.
import { workerUrl } from "/shared/js/worker-url.mjs";

export const MAP_READ_MS = 1000;   // a map change needs checking about once per second

export function createMapReader({ getFrame, onChange = () => {}, intervalMs = MAP_READ_MS, minConfidence = 0.7, onStatus = () => {} } = /** @type {any} */ ({})) {
  /** @type {Worker | null} */ let worker = null; let timer = 0, busy = false, seq = 0, ready = false, panel = null, miss = 0, pending = null;
  /** @type {null | { id: number, name: string, street: string, confidence: number }} */ let current = null;
  const stat = { reads: 0, ms: 0, panel: false, last: "not started" };
  const say = (t) => { stat.last = t; onStatus({ ...stat }); };

  async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); }

  function accept(read) {
    if (!read || read.confidence < minConfidence) { pending = null; return; }
    if (current && read.id === current.id) { current = { ...current, confidence: read.confidence }; pending = null; return; }
    if (!current || (pending && pending.id === read.id)) { current = { id: read.id, name: read.name, street: read.street, confidence: read.confidence }; pending = null; onChange(current); } else pending = read;
  }

  /** The part of the picture that holds the panel: the whole top-left block on a search, the panel's own box once it is known. */
  function region(cv) {
    const W = cv.width, H = cv.height;
    if (!panel) return { x: 0, y: 0, w: Math.floor(W * 0.55), h: Math.floor(H * 0.6) };
    const u = panel.scale, x = Math.max(0, panel.x - Math.round(4 * u)), y = Math.max(0, panel.y - Math.round(4 * u));
    return { x, y, w: Math.min(W - x, panel.right - x + Math.round(8 * u)), h: Math.min(H - y, Math.round(330 * u)) };
  }

  async function tick() {
    if (busy || !worker || !ready) return; busy = true;
    try {
      const cv = getFrame(); if (!cv) { say("no picture yet"); return; }
      const R = region(cv), ctx = cv.getContext("2d", { willReadFrequently: true }) || null;
      const d = ctx ? ctx.getImageData(R.x, R.y, R.w, R.h) : null; if (!d) { say("picture not readable"); return; }
      const id = ++seq, rel = panel ? { ...panel, x: panel.x - R.x, y: panel.y - R.y, right: panel.right - R.x, tab: { ...panel.tab, x: panel.tab.x - R.x, y: panel.tab.y - R.y } } : null;
      const out = await new Promise((res) => { const h = (e) => { if (e.data.type === "read" && e.data.id === id) { worker?.removeEventListener("message", h); res(e.data); } }; worker.addEventListener("message", h); worker.postMessage({ type: "read", id, rgba: d.data.buffer, w: R.w, h: R.h, panel: rel }, [d.data.buffer]); });
      stat.reads++; stat.ms = out.ms;
      if (out.panel) { panel = { ...out.panel, x: out.panel.x + R.x, y: out.panel.y + R.y, right: out.panel.right + R.x, tab: { ...out.panel.tab, x: out.panel.tab.x + R.x, y: out.panel.tab.y + R.y } }; miss = 0; stat.panel = true; }
      else if (++miss >= 3) { panel = null; stat.panel = false; }
      accept(out.read); say(out.read ? `${out.read.name} (${Math.round(out.read.confidence * 100)} %)` : out.panel ? "panel found, map not certain" : "minimap panel not found");
    } catch (e) { say(`error: ${/** @type {any} */ (e).message}`); } finally { busy = false; }
  }

  return {
    get current() { return current; },
    get status() { return { ...stat }; },
    /** Loads the map list and the picture signatures, starts the worker and the 1 s timer. Missing signatures: the title alone is used. */
    async start() {
      if (worker) return;
      const [maps, sprites] = await Promise.all([json("/data/game/maps.json"), json("/data/game/minimap-signatures.json").catch(() => [])]);
      worker = new Worker(workerUrl("/hub/map-worker.js"), { type: "module" });
      await new Promise((res) => { /** @type {Worker} */ (worker).onmessage = (e) => { if (e.data.type === "ready") res(0); }; /** @type {Worker} */ (worker).postMessage({ type: "init", maps: maps.map((m) => ({ id: m.id, name: m.name, street: m.street || "" })), sprites }); });
      ready = true; say("reading"); timer = /** @type {any} */ (setInterval)(tick, intervalMs); tick();
    },
    /** The reading rate changed (the page's parse rate): a new timer period, applied at once while reading. */
    setIntervalMs(ms) { intervalMs = Math.max(100, Number(ms) || MAP_READ_MS); if (timer && ready) { clearInterval(timer); timer = /** @type {any} */ (setInterval)(tick, intervalMs); } },
    stop() { clearInterval(timer); worker?.terminate(); worker = null; ready = false; panel = null; pending = null; say("stopped"); },
    tick,
    /** Forget the map (a new share, a new character). */
    reset() { current = null; pending = null; panel = null; miss = 0; },
  };
}
