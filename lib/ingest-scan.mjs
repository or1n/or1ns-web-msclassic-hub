// Saves one extension scan under data/cozy-markets/items/<id>/ (moved out of server.mjs, no change in what it does).
import { mkdir, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { parseJsonSafe } from "../../../../shared/node/schema.mjs";
import { canonicalId, knownItemId, sameScan, upsertItems, insertScan } from "./db.mjs";
import { categoryFor } from "./categories.mjs";
import { rowProblem } from "./price-check.mjs";
import { fullSet } from "./listing-delta.mjs";

export function createIngest({ send, readBody, db, DATA, MSCLASSIC }) {
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "scan";

  // Saves one extension scan. Each item goes under data/cozy-markets/items/<id>/ so every item has its own history.
  async function ingest(req, res) {
    let body;
    try { body = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
    if (!body || body.format !== "msclassic-market-v3" || !Array.isArray(body.items)) {
      return send(req, res, 400, { error: "expected format msclassic-market-v3 with an items array" });
    }
    const now = new Date().toISOString(), stamp = now.replace(/[:.]/g, "-");
    const capturedAt = Number.isFinite(Date.parse(body.captured_at)) ? body.captured_at : now;
    const saved = [], failed = [], skipped = [], duplicate = [];
    for (const given of body.items) {
      let item = given, partialOf = null;
      const id = canonicalId(db, Number(item.item_id));   // a cozy.markets id that was merged into another item files there
      if (!Number.isInteger(id) || id <= 0) { skipped.push({ id: item.item_id ?? null, why: "bad item id" }); continue; }
      // a partial read (only the new sightings) is made whole again before anything else looks at it
      if (item.delta) {
        const { delta, ...rest } = item, whole = fullSet(db, id, delta, item.listings || [], body.window_seconds || 86400);
        if (!whole) { skipped.push({ id, why: "partial read without its earlier scan" }); continue; }
        item = { ...rest, listings: whole.listings, captured_listings: whole.listings.length };
        partialOf = whole.full_at;
      }
      // listings were sent and none is possible: keep what we have instead of storing "nothing listed"
      if (item.listings?.length && item.listings.every((l) => rowProblem(l))) { skipped.push({ id, why: "no possible listing" }); continue; }
      const known = knownItemId(db, id);
      if (known != null && sameScan(db, known, { windowLabel: body.window || "24 hours", capturedAt, source: body.source || null, listings: item.listings || [] }) != null) { duplicate.push(id); continue; }
      const dir = join(DATA, "cozy-markets", "items", String(id));
      await mkdir(dir, { recursive: true });
      const file = join(dir, `${stamp}-${slug(item.item_name)}.json`);
      const record = { format: "msclassic-market-v3", source: "cozy.markets", window: body.window || "24 hours", captured_at: capturedAt, item };
      await writeFile(file, JSON.stringify(record, null, 2) + "\n", "utf8");
      try {
        upsertItems(db, [{ id, name: item.item_name, level: item.level ?? null, site_sub: item.site_sub ?? null, category: item.category || categoryFor({ siteCategory: item.site_category, siteSub: item.site_sub, name: item.item_name }), site_category: item.site_category ?? null, last_scanned: record.captured_at, listings: (item.listings || []).length, source: body.source || null }]);
        const scanId = insertScan(db, { itemId: id, windowLabel: body.window || "24 hours", windowSeconds: body.window_seconds || 86400, capturedAt, source: body.source || null, rawFile: file.slice(DATA.length + 1).split(sep).join("/"), filter: partialOf ? { delta: true, full_at: partialOf } : body.filter || null, listings: item.listings || [] });
        if (scanId == null) { skipped.push({ id, why: "unknown item" }); continue; }
      } catch (dbErr) { failed.push(id); if (req.suite?.log) req.suite.log.error("ingest: database write failed", { err: dbErr, item_id: id }); else console.error("db", dbErr.message); continue; }
      saved.push(file.slice(MSCLASSIC.length + 1));
    }
    // not ok: the extension then keeps its own copy of the scan instead of taking it as stored
    if (failed.length) return send(req, res, 500, { ok: false, error: "the database write failed", saved, failed, skipped, duplicate });
    return send(req, res, 200, { ok: true, saved, failed, skipped, duplicate });
  }
  return { ingest };
}
