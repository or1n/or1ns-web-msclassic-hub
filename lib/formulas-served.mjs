// The only files of /formulas/ (maple-watch/formulas/, then hub/formulas/) the browser may load (ROADMAP B9). They read video frames or run on every frame, so a server round trip
// per frame is impossible. Everything else under formulas/ is maths that stays on the server: pages get finished numbers from /api/*.
export const FORMULAS_SERVED = new Set([
  "vitals.mjs", "vitals-layout.mjs", "countdown.mjs", "buff-icons.mjs", "watch-rules.mjs", "watch-settings.mjs", "map-name.mjs", "map-title-reader.mjs", "map-read.mjs", "map-read-any.mjs", "map-title-closed.mjs", "minimap-panel.mjs", "exp.mjs", "overlay-config.mjs", "overlay-v3.mjs", "overlay-v4.mjs", "vitals-look.mjs", "vitals-look.json", "vitals-skins.mjs", "overlay-v4-migrate.mjs", "overlay-v4-panel.mjs", "overlay-layout.mjs", "overlay-anim.mjs", "overlay-triggers.mjs", "parse-rate.mjs", "watch-threshold.mjs",
]);
/** @param {string} rel path under /formulas/, e.g. "vitals.mjs" */
export const formulasServable = (rel) => FORMULAS_SERVED.has(rel);
