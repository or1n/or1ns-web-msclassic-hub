// One record per item, with the game id leading: everything the hub knows about one item in one object.
//   game id, name, every site's id, requirements, stats, the stat range, slots, gender, cash, price, description, icon (game client),
//   stats from every site (item_stats, by item), market prices, ClassicRank worn count, meowdb card, facts.
import { fromGameOnly } from "./game-facts.mjs";
import { fillOne } from "./game-pictures.mjs";
import { displayName } from "./item-cleanup.mjs";
import { notFlaggedSql } from "./listing-flags.mjs";
import { median } from "./stats.mjs";
import { gameItemDetailDto } from "./game-dto.mjs";
import { tableInfo } from "./sql-ident.mjs";
import { mergedListings } from "./mesowatch-market.mjs";
import { obtainOf } from "./item-obtain.mjs";
import { wornByGameId } from "./classicrank.mjs";
import { resolveItem } from "./game-link.mjs";
import { gameCols } from "./game-import.mjs";
import { identityOf } from "./resolve-item.mjs";

const hasCol = (db, t, c) => tableInfo(db, t).some((x) => x.name === c);
let wornCache = { at: 0, map: new Map() };

/** The full record for a hub id, or for { game } / { site, id }. Returns null when no item matches. */
export function itemRecord(db, { hub = null, game = null, site = null, id = null } = {}) {
  const itemId = resolveItem(db, { hub, game, site, id });
  if (itemId == null) {
    // a game item the hub has no market item for (should not happen after linkGame; kept so the game data still answers)
    if (game == null) return null;
    const g = db.prepare(`SELECT ${gameCols(db, "game_items")} FROM game_items WHERE game_id = ?`).get(Number(game));
    return g ? { id: null, game_id: g.game_id, name: g.name, game: gameItemDetailDto(g), ids: { game: String(g.game_id) }, stats: {}, market: null, worn: null } : null;
  }
  const it = fillOne(db, db.prepare("SELECT id, name, category, site_category, site_sub, level, job, game_id, meowdb_id, icon_url, usual, lowest, listings, last_scanned, source FROM items WHERE id = ?").get(itemId));
  const ids = {};
  for (const r of db.prepare("SELECT site, site_id FROM item_ids WHERE item_id = ? ORDER BY site").all(itemId)) (ids[r.site] ||= []).push(r.site_id);
  const one = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, v.length === 1 ? v[0] : v]));
  let gameRec = null;
  if (it.game_id != null) { const g = db.prepare(`SELECT ${gameCols(db, "game_items")} FROM game_items WHERE game_id = ?`).get(it.game_id); if (g) gameRec = gameItemDetailDto(g); }
  const stats = {};
  const statSql = hasCol(db, "item_stats", "item_id")
    ? "SELECT COALESCE(std_stat, stat) AS stat, value, raw, source, captured_at FROM item_stats WHERE item_id = ? ORDER BY source"
    : "SELECT stat, value, raw, source, captured_at FROM item_stats WHERE 0 AND ? IS NULL";
  for (const s of fromGameOnly(!!gameRec, db.prepare(statSql).all(itemId))) (stats[s.stat] ||= []).push({ value: s.value, raw: s.raw, source: s.source, at: s.captured_at });
  const scan = db.prepare("SELECT id, captured_at, window_label FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(itemId);
  let latest = null;
  if (scan) { const ls = db.prepare(`SELECT l.price FROM listings l WHERE l.scan_id = ? AND l.price > 0 AND ${notFlaggedSql("l")}`).all(scan.id).map((l) => l.price); latest = { captured_at: scan.captured_at, window: scan.window_label, listings: ls.length, lowest: ls.length ? Math.min(...ls) : null, median: median(ls) }; }
  const daily = db.prepare("SELECT day, source, median, low, high, n FROM daily_prices WHERE item_id = ? ORDER BY day DESC LIMIT 1").get(itemId) || null;
  const sold = db.prepare("SELECT COUNT(*) AS n, MAX(sold_at) AS last FROM sales WHERE item_id = ?").get(itemId);
  if (Date.now() - wornCache.at > 300e3) { try { wornCache = { at: Date.now(), map: wornByGameId(db) }; } catch { /* no worn table */ } }
  const w = it.game_id != null ? wornCache.map.get(it.game_id) : null;
  const card = it.meowdb_id != null ? db.prepare("SELECT json FROM cards WHERE item_id = ?").get(it.meowdb_id) : null;
  const c = card ? JSON.parse(card.json) : null;
  return {
    id: it.id, game_id: it.game_id, name: gameRec?.name || displayName(it.name), hub_name: it.name, cash: gameRec ? gameRec.cash : it.site_category === "Cash",
    category: { hub: it.category, site: it.site_category, sub: it.site_sub, game_kind: gameRec?.kind ?? null, game_slot: gameRec?.slot ?? null },
    ids: one,
    req: gameRec?.req ?? { level: it.level ?? null, jobs: it.job ? [it.job] : [] },
    stats: gameRec?.stats ?? null, stat_range: gameRec?.stat_range ?? null, slots: gameRec?.slots ?? null, gender: gameRec?.gender ?? null,
    npc_price: gameRec?.price ?? null, description: gameRec?.description ?? c?.description ?? null,
    icon: gameRec?.icon ?? it.icon_url ?? null,
    game: gameRec, site_stats: stats,
    market: { merged_listings: (() => { try { const l = mergedListings(db, itemId); return { count: l.length, lowest: l[0]?.price ?? null, sources: [...new Set(l.map((x) => x.source))], rows: l.slice(0, 100) }; } catch { return null; } })(), usual: it.usual, lowest: it.lowest, listings: it.listings, last_scanned: it.last_scanned, latest_scan: latest, daily, sales: { count: sold.n, last: sold.last } },
    obtain: (() => { try { return obtainOf(db, { game_id: it.game_id, name: gameRec?.name || it.name, meowdb_id: it.meowdb_id }); } catch { return null; } })(),   // NPC shops, monster drops, quest rewards, crafting: linked by game id
    worn: w ? { all: w.all ?? null, d30: w.d30 ?? null, d7: w.d7 ?? null, d1: w.d1 ?? null, rank: w.rank ?? null, female_pct: w.female_pct ?? null } : null,
    card: c ? { description: c.description ?? null, drops_player_gathered: Array.isArray(c.drops) ? c.drops.length : 0, buy: Array.isArray(c.buy) ? c.buy.length : 0 } : null,
    source: it.source,
    identity: identityOf(db, it.id),   // C4: canonical (game) id, state, every source id, where each field came from; null before m24 has run
  };
}
