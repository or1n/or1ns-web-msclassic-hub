// Ids of items on other sites (kerning.gg, msclassicfashion.com, ...).
import { txBegin, txCommit, txRollback } from "./sql.mjs";

/** Save a batch of ids from another site (kerning.gg, msclassicfashion.com, ...). Newest capture wins per (source, id). */
export function saveExternalIds(db, source, rows, capturedAt = new Date().toISOString()) {
  const up = db.prepare("INSERT INTO external_ids (source, ext_id, name, category, meta_json, captured_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source, ext_id) DO UPDATE SET name = excluded.name, category = excluded.category, meta_json = excluded.meta_json, captured_at = excluded.captured_at");
  txBegin(db);
  try { for (const r of rows) up.run(source, String(r.id), r.name ?? null, r.category ?? null, r.meta ? JSON.stringify(r.meta) : null, capturedAt); txCommit(db); }
  catch (e) { txRollback(db); throw e; }
  return rows.length;
}
/** @param {any} db @param {{ source?: string, q?: string, limit?: number }} [opts] */
export function externalIds(db, { source, q, limit = 500 } = {}) {
  const where = [], args = [];
  if (source) { where.push("source = ?"); args.push(source); }
  if (q) { where.push("name LIKE ?"); args.push("%" + q + "%"); }
  return db.prepare("SELECT source, ext_id, name, category, captured_at FROM external_ids" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY name LIMIT ?").all(...args, limit);
}
