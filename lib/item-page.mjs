// ROADMAP D6: one page per item. Everything the hub holds about one item id, in declared fields, paged and capped.
//   item (name, place, level, job, ids, prices, icon), game record (requirements, stats, slots), identity (C4: canon id, state, how, sources, lineage),
//   drop sources (item_drop_sources), price history days (item_history_days), deals (market_deals) and shop stock (shop_stock; no seller names).
// The browser gets finished rows; no formula runs there.
import { fillOne } from "./game-pictures.mjs";
import { displayName } from "./item-cleanup.mjs";
import { itemRecord } from "./item-record.mjs";
import { identityOf } from "./resolve-item.mjs";
import { itemShopStock } from "./site-data.mjs";

const cap = (v, def, max) => Math.max(1, Math.min(Math.trunc(Number(v)) || def, max));
const off = (v) => Math.max(0, Math.trunc(Number(v)) || 0);
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

/** Page of drop sources: { total, rows } sorted by kind, score, name. */
export function dropSourcesPage(db, itemId, { limit = 50, offset = 0 } = {}) {
  const total = safe(() => db.prepare("SELECT COUNT(*) AS n FROM item_drop_sources WHERE item_id = ?").get(itemId).n, 0);
  const rows = safe(() => db.prepare("SELECT kind, ref, name, level, maps_json, score, seen_at FROM item_drop_sources WHERE item_id = ? ORDER BY kind, score DESC, name LIMIT ? OFFSET ?")
    .all(itemId, cap(limit, 50, 200), off(offset)).map((r) => ({ kind: r.kind, ref: r.ref, name: r.name, level: r.level, maps: safe(() => (r.maps_json ? JSON.parse(r.maps_json) : []), []), score: r.score, seen_at: r.seen_at })), []);
  return { total, rows };
}

/** Page of daily price history, newest first. */
export function historyPage(db, itemId, { limit = 60, offset = 0 } = {}) {
  const total = safe(() => db.prepare("SELECT COUNT(*) AS n FROM item_history_days WHERE item_id = ?").get(itemId).n, 0);
  const rows = safe(() => db.prepare("SELECT day, sales, volume, listings, low, listed_median, sold_median, usual FROM item_history_days WHERE item_id = ? ORDER BY day DESC LIMIT ? OFFSET ?")
    .all(itemId, cap(limit, 60, 400), off(offset)), []);
  return { total, rows };
}

/** Page of stored deals for the item, newest first (no seller). */
export function dealsPage(db, itemId, { limit = 20, offset = 0 } = {}) {
  const total = safe(() => db.prepare("SELECT COUNT(*) AS n FROM market_deals WHERE item_id = ?").get(itemId).n, 0);
  const rows = safe(() => db.prepare("SELECT price, usual, pct_below, channel, room, tags_json, day, captured_at FROM market_deals WHERE item_id = ? ORDER BY captured_at DESC, sig LIMIT ? OFFSET ?")
    .all(itemId, cap(limit, 20, 100), off(offset)).map((r) => ({ price: r.price, usual: r.usual, pct_below: r.pct_below, channel: r.channel, room: r.room, tags: safe(() => (r.tags_json ? JSON.parse(r.tags_json) : []), []), day: r.day, captured_at: r.captured_at })), []);
  return { total, rows };
}

/** Site stat rows from { stat: [{ value, raw, source, at }] }; anything that is not a list (null, a game stat number) is skipped. */
export function statRows(siteStats) {
  if (!siteStats || typeof siteStats !== "object") return [];
  return Object.entries(siteStats).flatMap(([stat, arr]) => (Array.isArray(arr) ? arr : []).slice(0, 6).map((x) => ({ stat, value: x?.value ?? null, raw: x?.raw ?? null, source: x?.source ?? null, at: x?.at ?? null }))).slice(0, 120);
}

/** The whole page for a hub item id, or null when the item does not exist. Query: sources_*, history_*, deals_* (limit, offset). */
export function itemPage(db, itemId, q = {}) {
  const it = db.prepare("SELECT id FROM items WHERE id = ?").get(itemId);
  if (!it) return null;
  const rec = safe(() => itemRecord(db, { hub: itemId }), null);
  const base = fillOne(db, db.prepare("SELECT id, name, category, site_category, site_sub, level, job, game_id, meowdb_id, icon_url, usual, lowest, listings, last_scanned FROM items WHERE id = ?").get(itemId));
  const game = rec?.game ? {
    kind: rec.game.kind ?? null, slot: rec.game.slot ?? null, cash: !!rec.game.cash, req: rec.game.req ?? null, slots: rec.game.slots ?? null, gender: rec.game.gender ?? null,
    price: rec.game.price ?? null, description: rec.game.description ?? null, stat_range: rec.game.stat_range ?? null, icon: rec.game.icon ?? null,
  } : null;
  const stats = statRows(rec?.site_stats);
  const ident = safe(() => identityOf(db, itemId), null);
  return {
    item: { id: base.id, name: rec?.name || displayName(base.name), category: base.category, place: [base.site_category, base.site_sub].filter(Boolean), level: base.level, job: base.job, game_id: base.game_id, icon: base.game_id != null ? `/data/icons/game/${base.game_id}.png` : null, usual: base.usual, lowest: base.lowest, listings: base.listings, last_scanned: base.last_scanned },
    game, stats,
    identity: ident ? { canon_id: ident.canon_id, state: ident.state, how: ident.how, reason: ident.reason, candidates: ident.candidates.slice(0, 10), sources: ident.sources.slice(0, 40), lineage: ident.lineage.slice(0, 60) } : null,
    sources: dropSourcesPage(db, itemId, { limit: q.sources_limit, offset: q.sources_offset }),
    history: historyPage(db, itemId, { limit: q.history_limit, offset: q.history_offset }),
    deals: dealsPage(db, itemId, { limit: q.deals_limit, offset: q.deals_offset }),
    stock: itemShopStock(db, itemId, 20),
    quests: (rec?.obtain?.quests || []).slice(0, 60),
  };
}
