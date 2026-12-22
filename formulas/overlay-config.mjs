// The one overlay config (Maple Watch): ONE alert design shared by buff alerts and HP/MP alerts, which parts are on, and the parse rate of the readers.
// The HP/MP/EXP readout (individual or together, where on screen) stays in formulas/vitals-layout.mjs (/api/vitals/layout); HP and MP alert on/off and
// thresholds stay per profile in /api/alerts/hpmp. This file only holds what is shared by both.
//   normalizeOverlay(rawFileContent) -> { v: 2, updated_at, design, parts: { buffs: { on } }, parseFps, legacy? }
// Old files had { design, hpmpDesign } (two designs): design wins; a different hpmpDesign is kept under legacy.hpmpDesign (nothing is thrown away).
export const FPS_MIN = 1, FPS_MAX = 10, FPS_DEFAULT = 5;

/** A parse rate in frames a second: a whole number from 1 to 10 (anything else becomes the default). */
export function clampFps(v) {
  const n = Number(v);
  if (v === null || v === "" || v === undefined || !Number.isFinite(n)) return FPS_DEFAULT;
  return Math.min(FPS_MAX, Math.max(FPS_MIN, Math.round(n)));
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Any stored or posted value in, a complete overlay config out. */
export function normalizeOverlay(raw) {
  const i = isObj(raw) ? raw : {};
  const design = isObj(i.design) ? i.design : isObj(i.hpmpDesign) ? i.hpmpDesign : null;
  const out = {
    v: 2,
    updated_at: typeof i.updated_at === "string" ? i.updated_at : null,
    design,
    parts: { buffs: { on: typeof i.parts?.buffs?.on === "boolean" ? i.parts.buffs.on : true } },
    parseFps: clampFps(i.parseFps),
  };
  const legacy = isObj(i.legacy) ? { ...i.legacy } : {};
  if (isObj(i.design) && isObj(i.hpmpDesign) && !same(i.design, i.hpmpDesign)) legacy.hpmpDesign = i.hpmpDesign;
  if (Object.keys(legacy).length) out.legacy = legacy;
  return out;
}

/** Merge a posted change into the stored config. The old { hpmpDesign } post is read as the one design (an old page still open keeps working). */
export function mergeOverlay(stored, body) {
  const old = normalizeOverlay(stored), b = isObj(body) ? body : {};
  const next = { ...old, parts: { buffs: { ...old.parts.buffs } } };
  if (isObj(b.design)) next.design = b.design; else if (isObj(b.hpmpDesign)) next.design = b.hpmpDesign;
  if (typeof b.parts?.buffs?.on === "boolean") next.parts.buffs.on = b.parts.buffs.on;
  if ("parseFps" in b) next.parseFps = clampFps(b.parseFps);
  next.updated_at = new Date().toISOString();
  return normalizeOverlay(next);
}
