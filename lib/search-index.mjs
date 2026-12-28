// B3: a compact in-memory search index for item search. Rows are [id, name, category]; the lowercase name is kept beside them,
// so a search never touches SQL and the answer is a few small hits, not item records. Rebuilt only when the item table's version changes.
import { displayName } from "./item-cleanup.mjs";
const norm = (s) => String(s || "").toLowerCase();

/** @param {{ id: number, name: string, category?: string | null }[]} rows @param {string} version */
export function buildIndex(rows, version) {
  const ids = [], names = [], lower = [], cats = [];
  for (const r of rows) { if (!r.name) continue; ids.push(r.id); const shown = displayName(r.name); names.push(shown); lower.push(norm(shown)); cats.push(r.category || ""); }
  return { version, size: ids.length, ids, names, lower, cats };
}

/**
 * Hits for a query: an id match first, then names that start with it, then names that contain it; at most `limit` (1..50).
 * @returns {{ id: number, name: string, category: string }[]}
 */
export function searchIndex(index, q, limit = 20) {
  const text = norm(q).trim(), cap = Math.max(1, Math.min(50, Math.trunc(Number(limit)) || 20));
  if (!text) return [];
  const exact = [], starts = [], inside = [];
  for (let i = 0; i < index.size; i++) {
    if (String(index.ids[i]) === text) exact.push(i);
    else if (index.lower[i].startsWith(text)) starts.push(i);
    else if (index.lower[i].includes(text)) inside.push(i);
    if (exact.length + starts.length >= cap && starts.length >= cap) break;
  }
  return [...exact, ...starts, ...inside].slice(0, cap).map((i) => ({ id: index.ids[i], name: index.names[i], category: index.cats[i] }));
}

let cached = null;
/** The index for the current items table; `rowsOf()` and `versionOf()` are called only when the version changed. */
export function indexFor(versionOf, rowsOf) {
  const v = String(versionOf());
  if (!cached || cached.version !== v) cached = buildIndex(rowsOf(), v);
  return cached;
}
