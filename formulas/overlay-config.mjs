// The one overlay config (Maple Watch): v4 = groups of elements, alerts and panels (docs/OVERLAY-UX.md). Pure; schema and caps: overlay-v4.mjs (v3: overlay-v3.mjs, migration: overlay-v4-migrate.mjs).
//   normalizeOverlay(rawFileContent) -> v4 document (a v3 or v2 file, or nothing, is migrated; a newer v throws code "newer")
//   normalizeOverlayV2(raw)          -> the old { v: 2, design, parts, parseFps, legacy? } reader (kept: old files and old MWatch)
//   mergeOverlay(stored, body)       -> { ok:true, doc } | { ok:false, status: 400|409|413|422, error, current? }  (rev check, strict v3 validation)
//   overlayForVersion(doc, v)        -> v4 as is, the v3 shape for ?v=3, the v2 shape for ?v=2
// Old files had { design, hpmpDesign } (two designs): design wins; a different hpmpDesign is kept under legacy.hpmpDesign (nothing is thrown away).
import { normalizeV3, validateV3, migrateV2toV3, toV2, normalizeEffects, V3_MAX_BYTES } from "./overlay-v3.mjs";
import { normalizeV4, validateV4, V4_MAX_BYTES } from "./overlay-v4.mjs";
import { migrateV3toV4, toV3, mergePanels } from "./overlay-v4-migrate.mjs";
export { toV2, toV3, validateV3, validateV4, normalizeV3, normalizeV4, migrateV3toV4, V3_MAX_BYTES, V4_MAX_BYTES };
export const FPS_MIN = 10, FPS_MAX = 30, FPS_DEFAULT = 0;   // 0 = automatic (10 up to 20, by what the PC holds); manual 10 to 30

/** A parse rate in frames a second: 0 (automatic) or a whole number 10 to 30. Old saved 1 to 9 and junk become automatic. */
export function clampFps(v) {
  const n = Number(v);
  if (v === null || v === "" || v === undefined || !Number.isFinite(n)) return FPS_DEFAULT;
  return n < FPS_MIN ? FPS_DEFAULT : Math.min(FPS_MAX, Math.round(n));
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The v2 reader: any stored or posted v2-style value in, a complete v2 config out. */
export function normalizeOverlayV2(raw) {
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

/** Any stored value in, a v4 document out (v3 and v2 files are migrated). A file with a newer v than this program knows is refused (never rewritten). */
export function normalizeOverlay(raw) {
  const v = isObj(raw) ? raw.v : undefined;
  if (Number.isInteger(v) && v > 4) throw Object.assign(new Error(`overlay file is version ${v}, this program knows up to 4: update the program`), { code: "newer" });
  // A stored v4 whose panels were saved before the one-panel model (no `show`) is merged into ONE panel; v3 and v2 files too.
  if (v === 4) return Array.isArray(raw.elements) && raw.elements.some((e) => e?.kind === "panel" && !e.show) ? mergePanels(raw) : normalizeV4(raw);
  if (v === 3) return mergePanels(migrateV3toV4(raw));
  const doc = migrateV2toV3(normalizeOverlayV2(raw));
  doc.rev = isObj(raw) && Number.isInteger(raw.rev) ? Math.max(0, raw.rev) : 0;
  return mergePanels(migrateV3toV4(doc));
}

/** The document in the shape an older client reads: 4 as is, 3 for MWatch builds before the redesign, 2 for the oldest. */
export const overlayForVersion = (doc, v) => (Number(v) === 2 ? toV2(toV3(doc)) : Number(v) === 3 ? toV3(doc) : normalizeV4(doc));

/** Is this post an old-style v2 body (old page still open) or a partial? */
const isPartialPost = (b) => b.v === undefined || b.v === 2;
const stale = (cur) => ({ ok: false, status: 409, error: "stale rev: reload and apply your change again", current: cur });

/**
 * Apply a post to the stored document.
 * v4 body: strict validation, `rev` must equal the stored rev (409 with the stored document otherwise); rev goes up by one.
 * v3 body (old page): strict v3 validation, same rev rule, then migrated to v4. v2 / partial body: { design, hpmpDesign, parts, parseFps } applied (no rev).
 */
export function mergeOverlay(stored, body, now = new Date()) {
  let cur;
  try { cur = normalizeOverlay(stored); } catch (e) { return { ok: false, status: 422, error: String(e.message) }; }
  const b = isObj(body) ? body : {};
  let next;
  if (b.v === 4 || b.v === 3) {
    const chk = b.v === 4 ? validateV4(b) : validateV3(b);
    if (!chk.ok) return { ok: false, status: 400, error: chk.errors.join("; ") };
    if (JSON.stringify(b).length > V4_MAX_BYTES) return { ok: false, status: 413, error: "overlay document too large" };
    if (!Number.isInteger(b.rev) || b.rev !== cur.rev) return stale(cur);
    next = b.v === 4 ? normalizeV4({ ...b, legacy: cur.legacy, design: b.design ?? cur.design }) : mergePanels(migrateV3toV4({ ...b, legacy: cur.legacy, design: b.design ?? cur.design }));
  } else if (isPartialPost(b)) {
    next = { ...cur, parts: { buffs: { ...cur.parts.buffs } } };
    const d = isObj(b.design) ? b.design : isObj(b.hpmpDesign) ? b.hpmpDesign : null;
    if (d) {
      const m = migrateV3toV4(migrateV2toV3({ design: d, parseFps: cur.parseFps }));
      next.design = m.design;
      next.elements = [...m.elements.filter((e) => e.id === "buff-alert"), ...cur.elements.filter((e) => e.id !== "buff-alert")].slice(0, 64);
    }
    if (typeof b.parts?.buffs?.on === "boolean") next.parts.buffs.on = b.parts.buffs.on;
    if ("parseFps" in b) next.parseFps = clampFps(b.parseFps);
    if (isObj(b.auras) || isObj(b.elements)) return { ok: false, status: 400, error: "send the full document (v: 4) to change elements" };
  } else return { ok: false, status: 422, error: `unsupported overlay version ${b.v}` };
  next.rev = cur.rev + 1;
  next.updated_at = now.toISOString();
  return { ok: true, doc: normalizeV4(next) };
}
export { normalizeEffects };
