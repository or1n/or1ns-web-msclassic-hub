// /api/overlay handlers (v3 document, rev check). Registered by routes-data.mjs; the JSON file is the store (one document, no table).
import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { normalizeOverlay, mergeOverlay, overlayForVersion } from "./formulas/overlay-config.mjs";

const read = async (DATA) => { try { return JSON.parse(await readFile(join(DATA, "overlay.json"), "utf8")); } catch { return null; } };

/** GET /api/overlay[?v=2]: declared fields only (normalizeOverlay builds the document from known fields). */
export async function overlayGet(req, res, c) {
  const v = new URL(req.url, "http://x").searchParams.get("v");
  let doc;
  try { doc = normalizeOverlay(await read(c.DATA)); } catch (e) { return c.send(req, res, 422, { error: String(e.message) }); }
  c.send(req, res, 200, overlayForVersion(doc, v));
}

/** Body check for POST: an object with something to apply. */
export const overlayBody = (v) => (v && typeof v === "object" && !Array.isArray(v) && (v.v === 3 || v.design || v.hpmpDesign || v.parts || "parseFps" in v) ? { ok: true, value: v } : { ok: false, error: "a v3 document, or design, parts or parseFps, required" });

/** POST /api/overlay: v3 with rev (409 with the stored document when stale), or an old v2-style body. */
export const overlayPost = (broadcast) => async (req, res, c) => {
  const r = mergeOverlay(await read(c.DATA), c.body);
  if (!r.ok) return c.send(req, res, r.status, { error: r.error, ...(r.current ? { current: r.current } : {}) });
  const file = join(c.DATA, "overlay.json"), tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(r.doc, null, 1)); await rename(tmp, file);
  const body = /** @type {any} */ (c.body);
  if (body.design || body.hpmpDesign) broadcast("app", "design", r.doc.design);
  broadcast("app", "overlayconfig", { parts: r.doc.parts, parseFps: r.doc.parseFps, rev: r.doc.rev });
  c.send(req, res, 200, { ok: true, rev: r.doc.rev, updated_at: r.doc.updated_at, parseFps: r.doc.parseFps, parts: r.doc.parts });
};
