// What the hub still needs from each site (GET /api/need). The extension asks once, keeps the answer, and reads only what is missing or stale:
// nothing the game-file extract already holds is ever listed, and nothing the hub saved recently is listed again.
// Everything here is read-only, uses prepared statements on indexed columns and names every column (every column is named).
import { readdirSync, statSync } from "node:fs";
import { andWhere, oneOf } from "./sql-ident.mjs";
import { NEEDS_CARD } from "./game-facts.mjs";
import { join } from "node:path";

/** One table: which item fields the game-file extract (data/game/*.json, data/icons/game) already provides. A field marked "game" is never a need. */
export const COVERED = {
  name: "game", desc: "game", level: "game", type: "game", req: "game", stats: "game", game_id: "game", icon: "game (data/icons/game/<game_id>.png)",
  shops: "game (npcs.json, via npc-shops)", scrolls: "game (scrolls.json)", skills: "game (skills.json)", mobs: "game (mobs.json)",
  drops: "meowdb card (community drop rates; the game files hold no drop table)", prices: "sites (cozy.markets, meso.watch)", sales: "sites",
  megaphone: "kerning.gg", meso_rates: "g2g / meso.watch", worn: "classicrank", posts: "nexon.com",
};
export const SITES = ["cozy.markets", "meso.watch", "meowdb.com", "kerning.gg", "g2g", "classicrank", "nexon"];
/** Datasets each site can feed. */
export const SITE_DATASETS = {
  "cozy.markets": ["prices", "sales", "places", "icons"],
  "meso.watch": ["prices", "sales", "meso", "icons"],
  "meowdb.com": ["cards", "icons"],
  "kerning.gg": ["megaphone"],
  g2g: ["meso"],
  classicrank: ["worn"],
  nexon: ["posts"],
};
/** Seconds the extension may keep a STATIC dataset answer (cards, icons, places, nexon posts). Market datasets (prices, sales, megaphone, meso, worn) have no entry and no `fresh` list: they are always read. */
export const FRESH_UNTIL = { places: 3600, cards: 3600, icons: 3600, posts: 600 };
export const PAGE = 2000;

const PRICE_SOURCE = { "cozy.markets": "cozy.markets" };
const MESO_LIKE = { "meso.watch": "meso.watch%", g2g: "g2g%" };

/** A cheap number that changes when new rows land in the big append tables (rowid max is O(1)); the memo adds a short TTL for the rest. */
export function needVersion(db) {
  const r = db.prepare("SELECT (SELECT MAX(id) FROM price_points) AS a, (SELECT MAX(id) FROM sales) AS b, (SELECT MAX(id) FROM megaphone_feed) AS c, (SELECT MAX(id) FROM meso_prices) AS d, (SELECT MAX(id) FROM market_snapshots) AS e").get();
  return `${r.a}.${r.b}.${r.c}.${r.d}.${r.e}`;
}

const dirTimes = (...dirs) => dirs.map((d) => { try { return statSync(d).mtimeMs; } catch { return 0; } }).join("/");
const filesCache = new Map();
/** The file list of a folder, read again only when the folder's own time changed. */
function listDir(dir) {
  const t = dirTimes(dir), hit = filesCache.get(dir);
  if (hit && hit.t === t) return hit.names;
  let names = []; try { names = readdirSync(dir); } catch { /* none yet */ }
  filesCache.set(dir, { t, names });
  return names;
}
const hasTable = (db, name) => !!db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
const page = (rows, map) => { const more = rows.length > PAGE; const out = (more ? rows.slice(0, PAGE) : rows).map(map); return { out, more, next: more ? out[out.length - 1][0] : null }; };

/** Dataset builders: each returns { have: [count, newest], need?: [[...]], fresh?: [ids], more, next }. `after` pages by item id. */
const BUILD = {
  // Market data (prices, sales) is never listed as fresh or needed: the extension always reads it and the hub drops repeats. Only the count and newest time are given;
  // per-item watermarks come from buildMarks.
  prices(db, site) {
    if (site === "meso.watch") {
      const have = db.prepare("SELECT COUNT(DISTINCT item_id) AS n, MAX(captured_at) AS t FROM mesowatch_market").get();
      return { have: [have.n, have.t], more: false, next: null };
    }
    const src = PRICE_SOURCE[site] || site;
    const have = db.prepare("SELECT COUNT(DISTINCT item_id) AS n, MAX(captured_at) AS t FROM price_points WHERE source = ?").get(src);
    return { have: [have.n, have.t], more: false, next: null };
  },
  cards(db, site, { after }) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(captured_at) AS t FROM cards").get();
    // cards are keyed by the meowdb id here (that is what the extension reads from the page address); the cursor is a meowdb id too
    const fresh = db.prepare("SELECT i.meowdb_id AS item_id FROM cards c JOIN items i ON i.meowdb_id = c.item_id WHERE i.meowdb_id IS NOT NULL AND i.meowdb_id > ? ORDER BY i.meowdb_id LIMIT ?").all(after, PAGE + 1);
    // only the card holds drop rates (COVERED.drops); every other field of a card is already in the game files, so a card is needed for the drops alone (never for Cash Shop items, lib/game-facts.mjs)
    const need = db.prepare(`SELECT i.id AS id, i.meowdb_id AS mid, i.name AS name FROM items i WHERE i.meowdb_id > ? AND ${andWhere([NEEDS_CARD])} ORDER BY i.meowdb_id LIMIT ?`).all(after, PAGE + 1);
    return pack(have, fresh, need, (r) => [r.mid, r.id, r.name]);
  },
  sales(db) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(sold_at) AS t FROM sales").get();   // no fresh list: sales are append-only with a signature, so the hub drops a repeat
    return { have: [have.n, have.t], more: false, next: null };
  },
  // where an item sits (category, sub category, class): the game extract gives it for every item with a game id, so only items with neither need the site's list
  places(db, site, { after }) {
    const have = db.prepare("SELECT COUNT(*) AS n FROM items WHERE site_category IS NOT NULL OR game_id IS NOT NULL").get();
    const fresh = db.prepare("SELECT id AS item_id FROM items WHERE id > ? AND (site_category IS NOT NULL OR game_id IS NOT NULL) ORDER BY id LIMIT ?").all(after, PAGE + 1);
    const need = db.prepare("SELECT id, name FROM items WHERE id > ? AND id < 5000000 AND site_category IS NULL AND site_sub IS NULL AND game_id IS NULL ORDER BY id LIMIT ?").all(after, PAGE + 1);
    return pack({ n: have.n, t: null }, fresh, need);
  },
  megaphone(db) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(shouted_at) AS t FROM megaphone_feed").get();
    return { have: [have.n, have.t], more: false, next: null };
  },
  meso(db, site) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(captured_at) AS t FROM meso_prices WHERE source LIKE ?").get(MESO_LIKE[site] || site + "%");
    return { have: [have.n, have.t], more: false, next: null };
  },
  worn(db) {
    if (!hasTable(db, "worn")) return { have: [0, null], more: false, next: null };
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(captured_at) AS t FROM worn").get();
    return { have: [have.n, have.t], more: false, next: null };
  },
  icons(db, site, { DATA, after }) {
    const game = new Set(listDir(join(DATA, "icons", "game")).map((f) => f.replace(/\.\w+$/, "")));
    const mw = new Set(listDir(join(DATA, "icons", "meowdb")).map((f) => f.replace(/\.\w+$/, "")));
    const need = [];
    // an item whose game id has a game icon is covered; the rest need a picture from the site
    for (const r of db.prepare("SELECT id, game_id FROM items WHERE id > ? AND icon_url IS NULL ORDER BY id").iterate(after)) {
      const key = String(r.game_id ?? r.id);
      if (r.game_id != null && game.has(key)) continue;
      if (mw.has(key)) continue;
      need.push({ id: r.id, key });
      if (need.length > PAGE) break;
    }
    const { out, more, next } = page(need, (r) => [r.id, r.key]);
    return { have: [game.size + mw.size, null], need: out, more, next };
  },
  posts(db, site, { DATA }) {
    const names = listDir(join(DATA, "nexon", "posts"));
    const ids = [];
    for (const f of names) { const m = /^(general-post|news)-(\d+)\.json$/.exec(f); if (m) ids.push([m[1] === "news" ? "n" : "g", Number(m[2])]); }
    ids.sort((a, b) => b[1] - a[1]);
    const skip = ids.slice(0, PAGE);
    return { have: [ids.length, null], fresh: skip, more: ids.length > PAGE, next: null };   // "fresh" = posts already saved: [kind letter, id]; the site list is the only source of new ones
  },
};
function pack(have, fresh, need, mapNeed = (r) => [r.id, r.name]) {
  const f = page(fresh, (r) => r.item_id), n = page(need, mapNeed);
  return { have: [have.n, have.t], fresh: f.out, need: n.out, more: f.more || n.more, next: n.more || f.more ? Math.min(...[f.more ? f.next : Infinity, n.more ? n.next : Infinity]) : null };
}

/**
 * The answer for one site. opts: hours (price freshness, 1..168, default 6), ds (one dataset only), after (page cursor: item id), DATA.
 * Returns { site, t, have: { ds: [count, newest] }, need: { ds: [[...]] }, fresh: { ds: [ids] }, more: { ds: next-cursor } , fresh_until: { ds: seconds }, covered }.
 */
/** @param {any} db @param {string} site @param {{ hours?: number, ds?: string | null, after?: number, DATA?: string }} [opts] */
export function buildNeed(db, site, { hours = 6, ds = null, after = 0, DATA = "" } = {}) {
  const sets = SITE_DATASETS[site];
  if (!sets) return null;
  const hrs = Math.min(Math.max(Math.round(Number(hours)) || 6, 1), 168), cur = Math.max(Math.floor(Number(after)) || 0, 0);
  const out = { site, t: new Date().toISOString(), hours: hrs, have: {}, need: {}, fresh: {}, more: {}, fresh_until: {}, covered: Object.keys(COVERED).filter((k) => COVERED[k].startsWith("game")) };
  for (const name of sets) {
    if (ds && ds !== name) continue;
    const r = BUILD[name](db, site, { hours: hrs, after: cur, DATA });
    out.have[name] = r.have;
    if (r.need) out.need[name] = r.need;
    if (r.fresh) out.fresh[name] = r.fresh;
    if (r.more) out.more[name] = r.next ?? true;
    if (FRESH_UNTIL[name] != null) out.fresh_until[name] = FRESH_UNTIL[name];
  }
  return out;
}

/** Average-type prices (average, usual, median, p25/p75, trend) are read and sent only when the newest value the hub holds is at least this old. Same number in the extension (need.js). */
export const AVG_REFRESH_S = 3600;
/** Overlap when asking a history again: daily points go back this many days, intraday points this many hours. Same numbers in the extension (need.js). */
export const OVERLAP_DAYS = 2, OVERLAP_HOURS = 2;
/** Marks datasets per site: ds -> what its watermark is. */
export const MARK_DATASETS = {
  "cozy.markets": ["prices", "sales", "listings", "snapshots"],
  "meso.watch": ["prices", "sales", "history", "meso"],
  "meowdb.com": ["history"],
  "kerning.gg": ["megaphone"],
  g2g: ["meso"],
};
const MARK_SOURCES = { "meowdb.com": ["meowdb", "meowdb-sold"], "meso.watch": ["mesowatch", "meso.watch"] };
const tsOnly = (r) => [r.item_id, r.t, null];
/** The id a site's page knows: cozy.markets uses the hub item id, meso.watch the game id, meowdb.com its own id. Returns { join, id } SQL pieces for a table alias with an item_id column. */
const KEY_BY = { "cozy.markets": null, "meso.watch": "game_id", "meowdb.com": "meowdb_id" };
// the only SQL fragments keyed() can return (checked again where they are built into a query)
const KEY_IDS = ["s.item_id", "d.item_id", "i.game_id", "i.meowdb_id"], KEY_JOINS = ["", "JOIN items i ON i.id = s.item_id", "JOIN items i ON i.id = d.item_id"];
const keyed = (site, alias) => { const c = KEY_BY[site]; return c ? { join: `JOIN items i ON i.id = ${alias}.item_id`, id: `i.${c}` } : { join: "", id: `${alias}.item_id` }; };
/** Mark queries: each returns rows { item_id, t, sig? } with item_id > after, ordered by item id, PAGE + 1 rows at most (indexed per-item groups). */
const MARKS = {
  prices(db, site, after) {
    if (site === "meso.watch") return db.prepare("SELECT i.game_id AS item_id, MAX(m.captured_at) AS t FROM mesowatch_market m JOIN items i ON i.id = m.item_id WHERE i.game_id > ? GROUP BY i.game_id ORDER BY i.game_id LIMIT ?").all(after, PAGE + 1).map(tsOnly);
    return db.prepare("SELECT item_id, MAX(captured_at) AS t FROM price_points WHERE source = ? AND item_id > ? GROUP BY item_id ORDER BY item_id LIMIT ?").all(PRICE_SOURCE[site] || site, after, PAGE + 1).map(tsOnly);
  },
  sales(db, site, after) {
    const k = keyed(site, "s");
    const sig = db.prepare(`SELECT sig FROM sales WHERE item_id = (SELECT id FROM items WHERE ${oneOf(k.join ? KEY_BY[site] + " = ?" : "id = ?", ["game_id = ?", "meowdb_id = ?", "id = ?"])}) AND sold_at = ? ORDER BY id DESC LIMIT 1`);
    return db.prepare(`SELECT ${oneOf(k.id, KEY_IDS)} AS item_id, MAX(s.sold_at) AS t FROM sales s ${oneOf(k.join, KEY_JOINS)} WHERE ${oneOf(k.id, KEY_IDS)} > ? GROUP BY ${oneOf(k.id, KEY_IDS)} ORDER BY ${oneOf(k.id, KEY_IDS)} LIMIT ?`).all(after, PAGE + 1).map((r) => [r.item_id, r.t, sig.get(r.item_id, r.t)?.sig ?? null]);
  },
  listings(db, site, after) { return db.prepare("SELECT item_id, MAX(listed_at) AS t FROM listings WHERE item_id > ? AND listed_at IS NOT NULL GROUP BY item_id ORDER BY item_id LIMIT ?").all(after, PAGE + 1).map(tsOnly); },
  snapshots(db, site, after) { return hasTable(db, "market_snapshots") ? db.prepare("SELECT item_id, MAX(captured_at) AS t FROM market_snapshots WHERE item_id > ? GROUP BY item_id ORDER BY item_id LIMIT ?").all(after, PAGE + 1).map(tsOnly) : []; },
  history(db, site, after) {
    const src = MARK_SOURCES[site] || [site], qs = src.map(() => "?").join(",");
    const k = keyed(site, "d");
    return db.prepare(`SELECT ${oneOf(k.id, KEY_IDS)} AS item_id, MAX(d.day) AS t FROM daily_prices d ${oneOf(k.join, KEY_JOINS)} WHERE d.source IN (${qs}) AND ${oneOf(k.id, KEY_IDS)} > ? GROUP BY ${oneOf(k.id, KEY_IDS)} ORDER BY ${oneOf(k.id, KEY_IDS)} LIMIT ?`).all(...src, after, PAGE + 1).map(tsOnly);
  },
  meso(db, site, after) {   // per source: the newest meso rate time (the id is the source name, not an item)
    return db.prepare("SELECT source AS item_id, MAX(captured_at) AS t FROM meso_prices WHERE source LIKE ? GROUP BY source ORDER BY source LIMIT 200").all((MESO_LIKE[site] || site + "%")).map(tsOnly);
  },
  megaphone(db) { return db.prepare("SELECT world AS item_id, MAX(shouted_at) AS t FROM megaphone_feed GROUP BY world ORDER BY world LIMIT 50").all().map(tsOnly); },
};
/**
 * Watermarks of what the hub already holds, per item: { site, ds, marks: [[item id, newest time, newest signature | null]], more: next cursor | null }.
 * The extension reads everything on the page and sends only rows at or after the mark (the hub drops exact repeats). Items without a mark are read in full.
 * @param {any} db @param {string} site @param {string} ds @param {number} [after]
 */
export function buildMarks(db, site, ds, after = 0) {
  if (!MARK_DATASETS[site]?.includes(ds)) return null;
  const cur = Math.max(Math.floor(Number(after)) || 0, 0);
  const rows = MARKS[ds](db, site, cur), numeric = rows.length && typeof rows[0][0] === "number";
  const more = numeric && rows.length > PAGE;
  const marks = (more ? rows.slice(0, PAGE) : rows).filter((r) => r[1] != null);
  return { site, ds, t: new Date().toISOString(), marks, more: more ? marks[marks.length - 1][0] : null };
}
