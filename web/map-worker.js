// Reads the map name off the minimap panel away from the page's own thread (M11). One picture in, one reading out.
import { prepareMapData } from "/formulas/map-read.mjs";
import { readAnyMap } from "/formulas/map-read-any.mjs";

let data = null;
onmessage = (e) => {
  const m = e.data;
  if (m.type === "init") { data = prepareMapData(m.maps, m.sprites); postMessage({ type: "ready" }); return; }
  if (!data || m.type !== "read") return;
  const t0 = performance.now(), frame = { width: m.w, height: m.h, data: new Uint8ClampedArray(m.rgba) };
  const r = readAnyMap(frame, data, { maxFrac: 1 });   // open panel or closed bar, decided per frame
  postMessage({ type: "read", id: m.id, ms: performance.now() - t0, panel: r.panel, bar: r.bar, layout: r.layout, read: r.read, candidates: r.candidates });
};
