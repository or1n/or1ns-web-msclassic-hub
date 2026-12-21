// Reads the map name off the minimap panel away from the page's own thread (M11). One picture in, one reading out.
import { readMap, prepareMapData } from "/formulas/map-read.mjs";

let data = null;
onmessage = (e) => {
  const m = e.data;
  if (m.type === "init") { data = prepareMapData(m.maps, m.sprites); postMessage({ type: "ready" }); return; }
  if (!data || m.type !== "read") return;
  const t0 = performance.now(), frame = { width: m.w, height: m.h, data: new Uint8ClampedArray(m.rgba) };
  const r = readMap(frame, data, { panel: m.panel || null });
  postMessage({ type: "read", id: m.id, ms: performance.now() - t0, panel: r.panel, read: r.read, candidates: r.candidates });
};
