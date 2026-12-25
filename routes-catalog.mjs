// One catalogue for all MSClassic item data: data/catalog/items.json.
// Every app and the extension read it (GET /api/catalog or /data/catalog/items.json) and write to it through POST.
// Merging rules: an entry is keyed by item id; a placeholder name ("Item 123", "MeowDB", "Cozy Market") never
// replaces a real name; the newer scan time wins; facts are kept per item.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeAtomic } from "../../../shared/node/files.mjs";

const PLACEHOLDER = /^(item \d+|meowdb|cozy market.*|)$/i;

export async function readCatalog(dataRoot) {
  try {
    const j = JSON.parse(await readFile(join(dataRoot, "catalog", "items.json"), "utf8"));
    return { format: "msclassic-catalog-v1", items: Array.isArray(j.items) ? j.items : [] };
  } catch {
    return { format: "msclassic-catalog-v1", items: [] };
  }
}

function mergeOne(old, inc) {
  const name = PLACEHOLDER.test(inc.name || "") ? old.name : inc.name;
  const newer = !old.last_scanned || (inc.last_scanned && Date.parse(inc.last_scanned) >= Date.parse(old.last_scanned));
  return {
    ...old,
    id: old.id,
    name: name || old.name,
    category: inc.category || old.category || "Other",
    favorite: typeof inc.favorite === "boolean" ? inc.favorite : !!old.favorite,
    source: inc.source || old.source || null,
    crate: inc.crate || old.crate || null,
    usual: inc.usual ?? old.usual ?? null,
    facts: inc.facts || old.facts || null,
    last_scanned: newer ? (inc.last_scanned || old.last_scanned || null) : old.last_scanned,
    lowest: newer ? (inc.lowest ?? old.lowest ?? null) : old.lowest,
    listings: newer ? (inc.listings ?? old.listings ?? null) : old.listings,
  };
}

// one change at a time per file: two posts at once must not both start from the same old list
const queues = new Map();
function inTurn(file, job) {
  const next = (queues.get(file) ?? Promise.resolve()).then(job);
  queues.set(file, next.catch(() => {}));
  return next;
}
const catalogFile = (dataRoot) => join(dataRoot, "catalog", "items.json");

export const mergeCatalog = (dataRoot, incoming) => inTurn(catalogFile(dataRoot), () => mergeNow(dataRoot, incoming));
async function mergeNow(dataRoot, incoming) {
  const cur = await readCatalog(dataRoot);
  const byId = new Map(cur.items.map((x) => [Number(x.id), x]));
  for (const inc of incoming) {
    const id = Number(inc.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    byId.set(id, byId.has(id) ? mergeOne(byId.get(id), { ...inc, id }) : { id, name: inc.name || `Item ${id}`, category: inc.category || "Other", favorite: !!inc.favorite, source: inc.source || null, crate: inc.crate || null, usual: inc.usual ?? null, facts: inc.facts || null, last_scanned: inc.last_scanned || null, lowest: inc.lowest ?? null, listings: inc.listings ?? null });
  }
  const out = { format: "msclassic-catalog-v1", updated_at: new Date().toISOString(), items: [...byId.values()].sort((a, b) => a.id - b.id) };
  await writeAtomic(catalogFile(dataRoot), JSON.stringify(out, null, 1) + "\n");
  return out;
}

/** Drops the catalogue entries whose item the hub does not have (removed as not in the game files, or merged into another). Returns how many went. */
export const pruneCatalog = (dataRoot, keepIds) => inTurn(catalogFile(dataRoot), () => pruneNow(dataRoot, keepIds));
async function pruneNow(dataRoot, keepIds) {
  const cur = await readCatalog(dataRoot);
  const kept = cur.items.filter((x) => keepIds.has(Number(x.id)));
  const gone = cur.items.length - kept.length;
  if (!gone) return 0;
  await writeAtomic(catalogFile(dataRoot), JSON.stringify({ format: "msclassic-catalog-v1", updated_at: new Date().toISOString(), items: kept }, null, 1) + "\n");
  return gone;
}
