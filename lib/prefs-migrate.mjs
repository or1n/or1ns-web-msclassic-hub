// One-time, lossless import of what central-store.mjs mirrored (appstate/<app>.json) into the settings document of the same app.
// Only when the document does not exist yet: a stored document always wins (newest updated_at wins everywhere else too), and the
// appstate file is never changed or deleted. The document gets the file's own time, so any real edit afterwards is newer.
export const DOC_SOURCES = {
  "sin-builder": { file: "sin-funding", key: "sin-builder.state.v3" },
  "scroll-lab": { file: "scroll-lab", key: "scroll-lab.v2" },
  market: { file: "market-compass", prefix: "compass." },
};
const parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };

/** @param {string} app @param {Record<string, any>} state the mirrored key/value map  @returns {object | null} */
export function docFromAppstate(app, state) {
  const src = DOC_SOURCES[app];
  if (!src || !state || typeof state !== "object") return null;
  if (src.key) { const v = parse(state[src.key]); return v && typeof v === "object" && !Array.isArray(v) ? v : null; }
  const doc = {};
  for (const [k, raw] of Object.entries(state)) if (k.startsWith(src.prefix)) { const v = parse(raw); if (v !== undefined) doc[k] = v; }
  return Object.keys(doc).length ? doc : null;
}
