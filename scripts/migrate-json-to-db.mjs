// One-time (and safe to re-run) import of the JSON archive into data/msclassic.db.
// Raw files are never changed or deleted; the database becomes the index on top of them.
// Usage: node scripts/migrate-json-to-db.mjs   (run from apps/hub, or via the tray's hub)
import { readFile, readdir } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, upsertItems, insertScan, itemsSummary } from "../lib/db.mjs";
import { guardLiveDb } from "./live-db-guard.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, "..", "data");
await guardLiveDb(DATA);
const db = openDb(join(DATA, "msclassic.db"));
let scans = 0, skipped = 0;

// 1) catalogue
try {
  const cat = JSON.parse(await readFile(join(DATA, "catalog", "items.json"), "utf8"));
  upsertItems(db, cat.items || []);
} catch { /* no catalogue yet */ }

// 2) every scan file, oldest first, once each (the raw file name is unique per scan)
const itemsRoot = join(DATA, "cozy-markets", "items");
const already = new Set(db.prepare("SELECT raw_file FROM scans WHERE raw_file IS NOT NULL").all().map((r) => r.raw_file));
let ids = [];
try { ids = await readdir(itemsRoot); } catch { /* none */ }
for (const id of ids) {
  const files = (await readdir(join(itemsRoot, id))).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    const rel = `cozy-markets/items/${id}/${f}`;
    if (already.has(rel)) { skipped++; continue; }
    const rec = JSON.parse(await readFile(join(itemsRoot, id, f), "utf8"));
    const item = rec.item || {};
    upsertItems(db, [{ id: Number(id), name: item.item_name, category: item.category, last_scanned: rec.captured_at, listings: (item.listings || []).length, source: rec.source }]);
    insertScan(db, /** @type {any} */ ({ itemId: Number(id), windowLabel: rec.window || "24 hours", windowSeconds: 86400, capturedAt: rec.captured_at, source: rec.source, rawFile: rel, listings: item.listings || [] }));
    scans++;
  }
}

// 3) rules
try {
  const rules = JSON.parse(await readFile(join(DATA, "rules", "rules.json"), "utf8"));
  for (const r of rules.rules || []) db.prepare("INSERT OR REPLACE INTO rules (id, json, enabled, updated_at) VALUES (?, ?, ?, ?)").run(r.id, JSON.stringify(r), r.enabled === false ? 0 : 1, new Date().toISOString());
} catch { /* none */ }

// 4) meowdb cards (kept as reference with their permission status)
try {
  const dir = join(DATA, "reference", "meowdb");
  for (const f of (await readdir(dir)).filter((x) => x.endsWith(".json"))) {
    const c = JSON.parse(await readFile(join(dir, f), "utf8"));
    if (!c.item_id) continue;
    db.prepare("INSERT OR REPLACE INTO cards (item_id, name, json, source_url, captured_at, permission_status) VALUES (?, ?, ?, ?, ?, ?)").run(c.item_id, c.name, JSON.stringify(c), c.source_url, c.captured_at, c.permission_status);
  }
} catch { /* none */ }

console.log(`migrated: ${scans} new scans, ${skipped} already in the database`);
console.log("database totals:", JSON.stringify(itemsSummary(db)));
db.close();
