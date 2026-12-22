import { padArea } from "/hub/js/pin-area.mjs";
// Map reader (M11): the current map from the minimap panel in the shared game window picture. No game memory, no injection: pixels only.
// The page's capture hands over the whole window once per tick (`getFrame`, e.g. capture.full()); this crops the top-left part, a worker finds
// the panel (cached after the first hit), reads the two-line title and compares the picture with the extract's map sprites.
//   const mr = createMapReader({ getFrame: () => cap.full(), onChange: (m) => ... }); await mr.start();
//   mr.current -> { id, name, street, confidence } | null
// A new map counts after two equal reads in a row (one stray misread never switches the map). Uncertain reads are null.
import { workerUrl } from "/shared/js/worker-url.mjs";
import { createMapVote } from "/hub/js/map-vote.mjs";
import { readRecord } from "/hub/js/last-read.mjs";

export const MAP_READ_MS = 1000;   // a map change needs checking about once per second

export function createMapReader({ getFrame, onChange = () => {}, intervalMs = MAP_READ_MS, minConfidence = 0.7, onStatus = () => {} } = /** @type {any} */ ({})) {
  /** @type {Worker | null} */ let worker = null; let timer = 0, busy = false, seq = 0, ready = false, panel = null, miss = 0, layout = "", bar = null, hint = /** @type {{x:number,y:number,w:number,h:number} | null} */ (null);
  /** @type {null | { id: number, name: string, street: string, confidence: number }} */ let current = null;
  const stat = { reads: 0, ms: 0, panel: false, last: "not started" };
  const say = (t) => { stat.last = t; onStatus({ ...stat }); };

  async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); }

  // a majority vote over the last reads, hold-last-good for 20 s, fuzzy snapping to the map list (map-vote.mjs)
  const vote = createMapVote({ floor: minConfidence });
  let lastFrame = null, lastOk = 0;
  function accept(read, now = Date.now()) {
    const o = vote.push(read, now); if (read) lastOk = now;
    if (o.changed) { current = o.current; onChange(current); } else if (current && o.current) current = o.current;
  }

  /** The part of the picture that holds the panel: the whole top-left block on a search, the panel's own box once it is known. */
  function region(cv) {
    const W = cv.width, H = cv.height;
    if (!panel && !bar && hint) return { x: Math.floor(hint.x * W), y: Math.floor(hint.y * H), w: Math.max(8, Math.floor(hint.w * W)), h: Math.max(8, Math.floor(hint.h * H)) };   // the area pinned in Setup
    if (layout === "closed" && bar) return { x: 0, y: 0, w: Math.min(W, Math.floor(W * 0.55)), h: Math.min(H, Math.max(60, bar.y + bar.h * 3)) };   // the closed bar: a thin strip (an opening panel is seen in it by its tab)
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
      if (out.layout === "closed" && out.bar) { bar = { x: out.bar.x + R.x, y: out.bar.y + R.y, w: out.bar.w, h: out.bar.h, right: out.bar.orange.x + out.bar.orange.w + R.x }; layout = "closed"; panel = null; miss = 0; stat.panel = true; }
      else if (out.panel) { layout = "open"; bar = null; panel = { ...out.panel, x: out.panel.x + R.x, y: out.panel.y + R.y, right: out.panel.right + R.x, tab: { ...out.panel.tab, x: out.panel.tab.x + R.x, y: out.panel.tab.y + R.y } }; miss = 0; stat.panel = true; }
      else if (++miss >= 3) { panel = null; bar = null; layout = ""; stat.panel = false; }
      lastFrame = { w: cv.width, h: cv.height }; accept(out.read); say(out.read ? `${out.read.name} (${Math.round(out.read.confidence * 100)} %)` : out.layout ? `${out.layout === "closed" ? "title bar" : "minimap panel"} found, map not certain` : "map title not found");
    } catch (e) { say(`error: ${/** @type {any} */ (e).message}`); } finally { busy = false; }
  }

  return {
    get current() { return current; },
    /** What was read (last-read.mjs record): the title crop in picture pixels, the voted map, its confidence and age. */
    lastRead() {
      const p = panel, u = p ? p.scale : 1;
      return readRecord({ kind: "map", rect: layout === "closed" && bar ? { x: 0, y: bar.y, w: bar.right, h: bar.h } : p ? { x: p.x, y: p.y + 20 * u, w: p.right - p.x, h: 50 * u } : null, frame: lastFrame, value: current ? { id: current.id, name: current.name, street: current.street } : null, text: current ? `${current.street} ${current.name}`.trim() : "", confidence: current ? current.confidence : null, at: lastOk });
    },
    get status() { return { ...stat, layout }; },
    /** The Map watch area pinned in Setup (fractions of the window) or null: used while the panel is not yet found. */
    setHint(r) { hint = r && r.w > 0.01 && r.h > 0.01 ? padArea(r, 0.25) : null; },
    /** Loads the map list and the picture signatures, starts the worker and the 1 s timer. Missing signatures: the title alone is used. */
    async start() {
      if (worker) return;
      const [maps, sprites] = await Promise.all([json("/data/game/maps.json"), json("/data/game/minimap-signatures.json").catch(() => [])]);
      vote.setMaps(maps.map((m) => ({ id: m.id, name: m.name, street: m.street || "" }))); worker = new Worker(workerUrl("/hub/map-worker.js"), { type: "module" });
      await new Promise((res) => { /** @type {Worker} */ (worker).onmessage = (e) => { if (e.data.type === "ready") res(0); }; /** @type {Worker} */ (worker).postMessage({ type: "init", maps: maps.map((m) => ({ id: m.id, name: m.name, street: m.street || "" })), sprites }); });
      ready = true; say("reading"); timer = /** @type {any} */ (setInterval)(tick, intervalMs); tick();
    },
    /** The reading rate changed (the page's parse rate): a new timer period, applied at once while reading. */
    setIntervalMs(ms) { intervalMs = Math.max(100, Number(ms) || MAP_READ_MS); vote.setRate(1000 / intervalMs); if (timer && ready) { clearInterval(timer); timer = /** @type {any} */ (setInterval)(tick, intervalMs); } },
    stop() { clearInterval(timer); worker?.terminate(); worker = null; ready = false; panel = null; say("stopped"); },
    tick,
    /** Forget the map (a new share, a new character). */
    reset() { vote.reset(); current = null; panel = null; bar = null; layout = ""; miss = 0; },
  };
}
