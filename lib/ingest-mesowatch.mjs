import { saleStored } from "./sales-dedup.mjs";
// meso.watch item pages (https://meso.watch/data/markets/<world>/item/<type>_<gameId>.json) list sold items with price, time, seller and place.
// Every captured one is turned into rows of the sales table (the same table cozy.markets history fills), so price history has both sources.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
/** ISO text of a readable time, else null (sold_at is sorted and compared as text). */
const isoTime = (v) => { const d = new Date(v || NaN); return Number.isFinite(d.getTime()) ? d.toISOString() : null; };
export function ingestMesoWatch(db, ROOT) {
  const dir = join(ROOT, "research", "captures", "meso.watch");
  if (!existsSync(dir)) return { files: 0, added: 0 };
  const byGame = new Map(db.prepare("SELECT id, game_id FROM items WHERE game_id IS NOT NULL").all().map((r) => [Number(r.game_id), r.id]));
  const ins = db.prepare("INSERT OR IGNORE INTO sales (item_id, sold_at, price, qty, shop, channel, room, map_name, stats_json, captured_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  let files = 0, added = 0; const seen = new Set();
  for (const stamp of readdirSync(dir).sort().reverse()) {                    // newest capture of each page first
    const d = join(dir, stamp);
    let meta; try { meta = JSON.parse(readFileSync(join(d, "meta.json"), "utf8")); } catch { continue; }
    const m = String(meta.url || "").match(/[/]item[/][a-z]+_0*(\d+)[.]json$/i);
    if (!m || seen.has(meta.url) || !existsSync(join(d, "page.html"))) continue;
    seen.add(meta.url);
    const itemId = byGame.get(Number(m[1])); if (!itemId) continue;
    let rows; try { const t = readFileSync(join(d, "page.html"), "utf8"); rows = JSON.parse(t.slice(t.indexOf("["), t.lastIndexOf("]") + 1)); } catch { continue; }
    files++;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const r of rows) {
        const soldAt = isoTime(r.time);
        if (!soldAt || !(r.price > 0)) continue;
        const loc = String(r.location || ""), ch = loc.match(/<(\d+)>/);
        const sig = ["mw", r.id || [r.time, r.price, r.seller].join("|")].join(":");
        added += Number(ins.run(itemId, soldAt, Math.round(r.price), r.qty ?? 1, r.seller ?? null, ch ? Number(ch[1]) : null, null, loc.replace(/<\d+>/, "").trim() || null, r.tt ? JSON.stringify(r.tt) : null, meta.captured_at || new Date().toISOString(), sig).changes);
      }
      db.exec("COMMIT");
    } catch { db.exec("ROLLBACK"); }
  }
  return { files, added };
}

/** Files the sold rows of one meso.watch item list (the page's own `item/<type>_<id>.json`) straight into `sales`; same rows and signatures as the saved-file pass above, so nothing is counted twice. */
export function fileMesoWatchSold(db, id, rows, capturedAt = new Date().toISOString()) {
  const gid = Number(String(id || "").split(/[:_]/).pop()); const item = gid ? db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1").get(gid) : null;
  if (!item) return { matched: false, added: 0 };
  const ins = db.prepare("INSERT OR IGNORE INTO sales (item_id, sold_at, price, qty, shop, channel, room, map_name, stats_json, captured_at, sig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  let added = 0; db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of rows) {
      const soldAt = r ? isoTime(r.time) : null;
      if (!soldAt || !(r.price > 0)) continue;
      const loc = String(r.location || ""), ch = loc.match(/<(\d+)>/);
      if (saleStored(db, item.id, { sold_at: soldAt, price: r.price, shop: r.seller ?? null, channel: ch ? Number(ch[1]) : null })) continue;
      const sig = ["mw", r.id || [r.time, r.price, r.seller].join("|")].join(":");
      added += Number(ins.run(item.id, soldAt, Math.round(r.price), r.qty ?? 1, r.seller ?? null, ch ? Number(ch[1]) : null, null, loc.replace(/<\d+>/, "").trim() || null, r.tt ? JSON.stringify(r.tt) : null, capturedAt, sig).changes);
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { matched: true, item_id: item.id, added };
}
