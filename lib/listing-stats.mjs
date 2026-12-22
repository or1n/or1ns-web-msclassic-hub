// D1: every scanned listing and every sale keeps its notable stats as rows you can query (listing_stats), each with the item's clean
// value and range from the game files beside it (base, lo, hi). The raw JSON on listings.stats_json and sales.stats_json stays as it was.
// syncListingStats fills the table from the rows it has not seen yet (a watermark per source), so every ingest path is covered without a hook in each.
import { txBegin, txCommit, txRollback } from "./sql.mjs";
import { ident } from "./sql-ident.mjs";
import { GAME_STAT } from "./game-dto.mjs";

/** The stats worth asking about (the keys the sites' listings use). `slots` is its own column on listings. */
export const NOTABLE = ["watk", "matk", "str", "dex", "int", "luk", "critRate", "critDamage", "wdef", "mdef", "acc", "avoid", "speed", "jump", "hp", "mp"];
// the game files call crit rate and damage by other names than the sites do
const SITE_OF_GAME = { crit: "critRate", crit_dmg: "critDamage" };

/** @param {unknown} json a stats object or its JSON text @returns {Record<string, number>} the notable stats with a non-zero number */
export function notableStats(json) {
  let o; try { o = typeof json === "string" ? JSON.parse(json) : json; } catch { return {}; }
  if (!o || typeof o !== "object") return {};
  /** @type {Record<string, number>} */ const out = {};
  for (const k of NOTABLE) { const v = /** @type {any} */ (o)[k]; if (typeof v === "number" && Number.isFinite(v) && v !== 0) out[k] = v; }
  return out;
}

/** The item's clean value and range per stat, in the sites' stat names, from a game item's stat_range_json. @returns {Record<string, { base: number, lo: number, hi: number }>} */
export function rangesOf(statRangeJson) {
  let o; try { o = JSON.parse(String(statRangeJson ?? "null")); } catch { return {}; }
  if (!o || typeof o !== "object") return {};
  /** @type {Record<string, { base: number, lo: number, hi: number }>} */ const out = {};
  for (const [k, r] of Object.entries(o)) {
    const g = /** @type {string | undefined} */ (/** @type {any} */ (GAME_STAT)[k]); const name = SITE_OF_GAME[g ?? ""] ?? g;
    if (!name || !NOTABLE.includes(name) || !r || typeof r !== "object") continue;
    const rr = /** @type {any} */ (r), base = Number(rr.base), lo = Number(rr.min), hi = Number(rr.max);
    if (Number.isFinite(base) && Number.isFinite(lo) && Number.isFinite(hi)) out[name] = { base, lo, hi };
  }
  return out;
}

const SOURCES = /** @type {const} */ ([["listing", "listings"], ["sale", "sales"]]);
const SOURCE_TABLES = SOURCES.map((s) => s[1]);

/** Files the stats of every listing and sale not seen yet. Returns { rows, scanned }. @param {any} db */
export function syncListingStats(db, { batch = 5000, maxBatches = 1000 } = {}) {
  const out = { rows: 0, scanned: 0 };
  /** @type {Map<number, Record<string, { base: number, lo: number, hi: number }>>} */ const cache = new Map();
  let rangeFor = null; try { rangeFor = db.prepare("SELECT g.stat_range_json AS r FROM items i JOIN game_items g ON g.game_id = i.game_id WHERE i.id = ?"); } catch { /* no game files loaded yet: stats are filed without a range */ }
  const ranges = (/** @type {number} */ itemId) => { if (!cache.has(itemId)) { let r; try { r = rangeFor?.get(itemId); } catch { r = null; } cache.set(itemId, r?.r ? rangesOf(r.r) : {}); } return cache.get(itemId); };
  const getMark = db.prepare("SELECT last_id FROM listing_stats_mark WHERE source = ?"), setMark = db.prepare("INSERT INTO listing_stats_mark (source, last_id) VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET last_id = excluded.last_id");
  const ins = db.prepare("INSERT OR REPLACE INTO listing_stats (source, ref_id, item_id, stat, value, base, lo, hi) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  for (const [source, table] of SOURCES) {
    let last = Number(getMark.get(source)?.last_id ?? 0);
    const next = db.prepare(`SELECT id, item_id, stats_json FROM ${ident(table, SOURCE_TABLES)} WHERE id > ? AND stats_json IS NOT NULL ORDER BY id LIMIT ?`);
    const top = db.prepare(`SELECT MAX(id) AS m FROM ${ident(table, SOURCE_TABLES)}`);
    for (let b = 0; b < maxBatches; b++) {
      const rows = next.all(last, batch);
      if (!rows.length) { const m = Number(top.get()?.m ?? last); if (m > last) { setMark.run(source, m); } break; }
      txBegin(db);
      try {
        for (const r of rows) {
          out.scanned++;
          const st = notableStats(r.stats_json); if (!Object.keys(st).length) continue;
          const rg = ranges(Number(r.item_id));
          for (const [stat, value] of Object.entries(st)) { const x = rg?.[stat]; ins.run(source, r.id, r.item_id, stat, value, x?.base ?? null, x?.lo ?? null, x?.hi ?? null); out.rows++; }
        }
        last = Number(rows[rows.length - 1].id); setMark.run(source, last);
        txCommit(db);
      } catch (e) { txRollback(db); throw e; }
    }
  }
  return out;
}
