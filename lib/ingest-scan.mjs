// Saves one extension scan under data/cozy-markets/items/<id>/ (moved out of server.mjs, no change in what it does).
import { mkdir, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { parseJsonSafe } from "../../../../shared/node/schema.mjs";
import { canonicalId, upsertItems, insertScan } from "./db.mjs";
import { categoryFor } from "./categories.mjs";

export function createIngest({ send, readBody, db, DATA, MSCLASSIC }) {
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "scan";

  // Saves one extension scan. Each item goes under data/cozy-markets/items/<id>/ so every item has its own history.
  async function ingest(req, res) {
    let body;
    try { body = parseJsonSafe(await readBody(req)); } catch { return send(req, res, 400, { error: "bad JSON" }); }
    if (!body || body.format !== "msclassic-market-v3" || !Array.isArray(body.items)) {
      return send(req, res, 400, { error: "expected format msclassic-market-v3 with an items array" });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const saved = [];
    for (const item of body.items) {
      const id = canonicalId(db, Number(item.item_id));   // a cozy.markets id that was merged into another item files there
      if (!Number.isInteger(id) || id <= 0) continue;
      const dir = join(DATA, "cozy-markets", "items", String(id));
      await mkdir(dir, { recursive: true });
      const file = join(dir, `${stamp}-${slug(item.item_name)}.json`);
      const record = { format: "msclassic-market-v3", source: "cozy.markets", window: body.window || "24 hours", captured_at: body.captured_at || stamp, item };
      await writeFile(file, JSON.stringify(record, null, 2) + "\n", "utf8");
      try {
        upsertItems(db, [{ id, name: item.item_name, level: item.level ?? null, site_sub: item.site_sub ?? null, category: item.category || categoryFor({ siteCategory: item.site_category, siteSub: item.site_sub, name: item.item_name }), site_category: item.site_category ?? null, last_scanned: record.captured_at, listings: (item.listings || []).length, source: body.source || null }]);
        insertScan(db, { itemId: id, windowLabel: body.window || "24 hours", windowSeconds: body.window_seconds || 86400, capturedAt: body.captured_at || stamp, source: body.source || null, rawFile: file.slice(DATA.length + 1).split(sep).join("/"), filter: body.filter || null, listings: item.listings || [] });
      } catch (dbErr) { console.error("db", dbErr.message); }
      saved.push(file.slice(MSCLASSIC.length + 1));
    }
    return send(req, res, 200, { ok: true, saved });
  }
  return { ingest };
}
