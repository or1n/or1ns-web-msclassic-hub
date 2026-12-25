import { fileSales } from "./facts.mjs";
// meso.watch item pages (https://meso.watch/data/markets/<world>/item/<type>_<gameId>.json) list sold items with price, time, seller and place.
// Every captured one is turned into rows of the sales table (the same table cozy.markets history fills), so price history has both sources.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
/** One meso.watch sold row as a sale for fileSales. */
function saleRow(r) {
  if (!r) return null;
  const loc = String(r.location || ""), ch = loc.match(/<(\d+)>/);
  return { sold_at: r.time, price: r.price, qty: r.qty ?? 1, shop: r.seller || null, channel: ch ? Number(ch[1]) : null, room: null, map_name: loc.replace(/<\d+>/, "").trim() || null, stats_json: r.tt ? JSON.stringify(r.tt) : null, legacySig: r.id ? "mw:" + r.id : undefined };
}
export function ingestMesoWatch(db, ROOT) {
  const dir = join(ROOT, "research", "captures", "meso.watch");
  if (!existsSync(dir)) return { files: 0, added: 0 };
  const byGame = new Map(db.prepare("SELECT id, game_id FROM items WHERE game_id IS NOT NULL").all().map((r) => [Number(r.game_id), r.id]));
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
      added += fileSales(db, itemId, rows.map(saleRow), { capturedAt: meta.captured_at || new Date().toISOString() }).added;
      db.exec("COMMIT");
    } catch { db.exec("ROLLBACK"); }
  }
  return { files, added };
}

/** Files the sold rows of one meso.watch item list (the page's own `item/<type>_<id>.json`) straight into `sales`; same rows and signatures as the saved-file pass above, so nothing is counted twice. */
export function fileMesoWatchSold(db, id, rows, capturedAt = new Date().toISOString()) {
  const gid = Number(String(id || "").split(/[:_]/).pop()); const item = gid ? db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1").get(gid) : null;
  if (!item) return { matched: false, added: 0 };
  let r; db.exec("BEGIN IMMEDIATE");
  try { r = fileSales(db, item.id, rows.map(saleRow), { capturedAt, site: "meso.watch" }); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
  return { matched: true, item_id: item.id, added: r.added };
}
