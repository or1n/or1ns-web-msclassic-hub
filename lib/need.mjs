// What the hub still needs from each site (GET /api/need). The extension asks once, keeps the answer, and reads only what is missing or stale:
// nothing the game-file extract already holds is ever listed, and nothing the hub saved recently is listed again.
// Everything here is read-only, uses prepared statements on indexed columns and names every column (every column is named).
import { readdirSync, statSync } from "node:fs";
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
  "cozy.markets": ["prices", "sales", "icons"],
  "meso.watch": ["prices", "sales", "meso", "icons"],
  "meowdb.com": ["cards", "icons"],
  "kerning.gg": ["megaphone"],
  g2g: ["meso"],
  classicrank: ["worn"],
  nexon: ["posts"],
};
/** Seconds the extension may skip asking again, per dataset. */
export const FRESH_UNTIL = { prices: 900, sales: 300, cards: 3600, icons: 3600, megaphone: 120, meso: 600, worn: 3600, posts: 600 };
export const PAGE = 2000;

const PRICE_SOURCE = { "cozy.markets": "cozy.markets" };
const MESO_LIKE = { "meso.watch": "meso.watch%", g2g: "g2g%" };

/** A cheap number that changes when new rows land in the big append tables (rowid max is O(1)); the memo adds a short TTL for the rest. */
export function needVersion(db) {
  const r = db.prepare("SELECT (SELECT MAX(id) FROM price_points) AS a, (SELECT MAX(id) FROM sales) AS b, (SELECT MAX(id) FROM megaphone_feed) AS c, (SELECT MAX(id) FROM meso_prices) AS d").get();
  return `${r.a}.${r.b}.${r.c}.${r.d}`;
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
  prices(db, site, { hours, after }) {
    const cutoff = new Date(Date.now() - hours * 3600e3).toISOString();
    if (site === "meso.watch") {
      const have = db.prepare("SELECT COUNT(DISTINCT item_id) AS n, MAX(captured_at) AS t FROM mesowatch_market").get();
      const fresh = db.prepare("SELECT DISTINCT item_id FROM mesowatch_market WHERE item_id > ? AND captured_at >= ? ORDER BY item_id LIMIT ?").all(after, cutoff, PAGE + 1);
      const need = db.prepare("SELECT i.id AS id, i.name AS name FROM items i WHERE i.id > ? AND i.usual IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mesowatch_market m WHERE m.item_id = i.id AND m.captured_at >= ?) ORDER BY i.id LIMIT ?").all(after, cutoff, PAGE + 1);
      return pack(have, fresh, need);
    }
    const src = PRICE_SOURCE[site] || site;
    const have = db.prepare("SELECT COUNT(DISTINCT item_id) AS n, MAX(captured_at) AS t FROM price_points WHERE source = ?").get(src);
    const fresh = db.prepare("SELECT DISTINCT item_id FROM price_points WHERE source = ? AND item_id > ? AND captured_at >= ? ORDER BY item_id LIMIT ?").all(src, after, cutoff, PAGE + 1);
    const need = db.prepare("SELECT i.id AS id, i.name AS name FROM items i WHERE i.id > ? AND i.usual IS NOT NULL AND NOT EXISTS (SELECT 1 FROM price_points p WHERE p.source = ? AND p.item_id = i.id AND p.captured_at >= ?) ORDER BY i.id LIMIT ?").all(after, src, cutoff, PAGE + 1);
    return pack(have, fresh, need);
  },
  cards(db, site, { after }) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(captured_at) AS t FROM cards").get();
    // cards are keyed by the meowdb id here (that is what the extension reads from the page address); the cursor is a meowdb id too
    const fresh = db.prepare("SELECT i.meowdb_id AS item_id FROM cards c JOIN items i ON i.id = c.item_id WHERE i.meowdb_id IS NOT NULL AND i.meowdb_id > ? ORDER BY i.meowdb_id LIMIT ?").all(after, PAGE + 1);
    // only the card holds drop rates (COVERED.drops); every other field of a card is already in the game files, so a card is needed for the drops alone
    const need = db.prepare("SELECT i.id AS id, i.meowdb_id AS mid, i.name AS name FROM items i WHERE i.meowdb_id > ? AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.id) ORDER BY i.meowdb_id LIMIT ?").all(after, PAGE + 1);
    return pack(have, fresh, need, (r) => [r.mid, r.id, r.name]);
  },
  sales(db) {
    const have = db.prepare("SELECT COUNT(*) AS n, MAX(sold_at) AS t FROM sales").get();   // sales are append-only with a signature, so a repeat is dropped by the hub; nothing to list
    return { have: [have.n, have.t], more: false, next: null };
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
    out.fresh_until[name] = FRESH_UNTIL[name];
  }
  return out;
}
