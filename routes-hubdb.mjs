import { andWhere } from "./lib/sql-ident.mjs";
import { CASH_ITEM, fromGameOnly } from "./lib/game-facts.mjs";
import { credited } from "./lib/meso-source.mjs";
import { fillOne, gameNpcPrice } from "./lib/game-pictures.mjs";
import { memo } from "./lib/memo.mjs";
import { marketOf } from "./lib/meowdb-market.mjs";
import { mesowatchOf } from "./lib/mesowatch-market.mjs";
import { cols } from "./lib/fields.mjs";
import { displayName } from "./lib/item-cleanup.mjs";
import { itemRecord } from "./lib/item-record.mjs";
import { matchesSub } from "./web/js/web-logic.mjs";
import { paged } from "../../../shared/node/paging.mjs";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";

/** Fields /api/hub/items may return (declared once; ?fields= narrows to a subset). */
export const HUB_ITEM_FIELDS = ["id", "name", "top", "group", "sub", "level", "job", "game_id", "meowdb_id", "icon_url", "usual", "lowest", "listings", "last_scanned", "npc_price", "nx_price", "has_card", "has_history", "untraded"];
/** Items whose latest market read shows nothing listed and nothing ever sold: they have no market price to get (they are still read again on request). */
const untradedIds = (db) => new Set(db.prepare("SELECT item_id, listed, sold, MAX(captured_at) FROM market_snapshots GROUP BY item_id").all().filter((s) => s.listed === 0 && s.sold === 0).map((s) => s.item_id));
const markUntraded = (ids) => (r) => ({ ...r, untraded: r.usual == null && !r.listings && ids.has(r.id) });
// The central item database: one place that joins everything the hub knows about an item (the market item, its stats from every source,
// its meowdb card, its listings, sales and history) and groups items the way the game does:
//   Equip (clothing, weapons) · Use (potion, buff, scroll, throwing star ...) · Set-up · Etc · Cash (coupon, pet equip, store permit ...)
// Read-only. Every web app and the extension read the same rows; apps only keep their own maths.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { keepLegacyBody, noBody } from "./lib/legacy-body.mjs";

const TOPS = ["Equip", "Use", "Setup", "Etc", "Cash"];            // Cash is everything from the Cash Shop (NX): cash equips, coupons, pets, store permits ...
const SLOT_SUBS = new Set(["Hat", "Top", "Overall", "Bottom", "Gloves", "Shoes", "Cape", "Shield", "Earring", "Claw", "Dagger", "Bow", "Crossbow", "Wand", "Staff", "Spear", "Polearm"]);
const WEAPON = /sword|axe|blunt|polearm|spear|claw|dagger|bow|crossbow|wand|staff/i;

/** The game's top category and sub category of one items row. */
export function placeOf(r) {
  let site = String(r.site_category || "").split(" · ")[0];
  if (/^cash equip$/i.test(site)) site = "Cash";
  let top = TOPS.find((t) => t.toLowerCase() === site.toLowerCase()) || null;
  let sub = r.site_sub || null;
  const cat = r.category;
  if (!top) {
    if (cat === "Scrolls" || cat === "Scroll" || cat === "Stars") { top = "Use"; sub = sub || (cat === "Stars" ? "Throwing Star" : "Scroll"); }
    else if (TOPS.includes(cat)) top = cat;
    else if (SLOT_SUBS.has(cat) || WEAPON.test(cat || "")) { top = "Equip"; sub = sub || cat; }
    else if (SLOT_SUBS.has(site) || WEAPON.test(site)) { top = "Equip"; sub = sub || site; }
  }
  if (top === "Equip" && !sub && SLOT_SUBS.has(cat)) sub = cat;
  if (top === "Cash" && sub) sub = sub.replace(/^Cash /i, "");
  return { top: top || "Other", sub: sub || null, group: top === "Equip" ? (WEAPON.test(sub || "") ? "Weapons" : "Clothing") : null };
}

const gameRecordOf = (db, gameId) => { try { return db.prepare("SELECT game_id FROM game_items WHERE game_id = ?").get(gameId); } catch { return null; } };

const toRow = (r, stats = {}) => {
  const p = placeOf(r);
  return { id: r.id, name: r.name, top: p.top, group: p.group, sub: p.sub, level: r.level ?? stats.req_level ?? null, job: r.job ?? null, game_id: r.game_id ?? null, meowdb_id: r.meowdb_id ?? null, icon_url: r.icon_url ?? null, usual: r.usual ?? null, lowest: r.lowest ?? null, listings: r.listings ?? null, last_scanned: r.last_scanned ?? null, npc_price: stats.npc_price ?? stats.npc_sell_back_per_unit ?? null, nx_price: stats.nx_price ?? null };
};

const GAPS_LIMIT = 1024 * 1024;
// What a (sub)category is missing, per kind of data, with the ids to fetch. Drives the per-category buttons on the Wiki.
// GET ?top=&sub= for a category, or POST { ids, names } for exactly the rows a table shows (buffs, cash shop, crafting, shops).
function gaps(db, url, body) {
  const q = url.searchParams;
  const top = body.top ?? q.get("top"), sub = body.sub ?? q.get("sub");
  const ids = Array.isArray(body.ids) ? new Set(body.ids.map(Number)) : null;
  const names = Array.isArray(body.names) ? new Set(body.names.map((n) => String(n).toLowerCase())) : null;
  const cards = new Set(db.prepare("SELECT item_id FROM cards").all().map((c) => c.item_id));
  const hist = new Set(db.prepare("SELECT DISTINCT item_id FROM market_snapshots").all().map((c) => c.item_id));
  const cashIds = new Set(db.prepare(`SELECT i.id AS id FROM items i WHERE ${andWhere([CASH_ITEM])}`).all().map((c) => c.id));
  let rows = db.prepare(`SELECT ${cols("items")} FROM items`).all().map((r) => fillOne(db, r)).map((r) => ({ ...toRow(r, {}), has_card: cards.has(r.meowdb_id ?? -1), cash: cashIds.has(r.id), has_history: hist.has(r.id) })).map(markUntraded(untradedIds(db)));
  if (top) rows = rows.filter((r) => r.top === top);
  if (sub) rows = rows.filter((r) => matchesSub(r, sub));
  if (ids || names) rows = rows.filter((r) => (ids && (ids.has(r.id) || ids.has(r.meowdb_id))) || (names && names.has(String(r.name).toLowerCase())));
  // every parameter of the scope: how many items hold it at all (a potion has no level or class) and how many of those have it
  const npc = new Set(db.prepare("SELECT DISTINCT name_key FROM item_stats WHERE stat IN ('npc_price','npc_sell_back_per_unit') AND value IS NOT NULL").all().map((s) => s.name_key));
  const nk = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hasLevel = (r) => r.top === "Equip" || /^(Throwing Star|Arrow|Bullet)$/.test(r.sub || "");
  const FIELDS = { icon: [(r) => !!r.icon_url], level: [(r) => r.level != null, hasLevel], job: [(r) => !!r.job, (r) => r.top === "Equip"], price: [(r) => r.usual != null || r.untraded], npc: [(r) => npc.has(nk(r.name)) || gameNpcPrice(db, r) != null], listings: [(r) => r.listings != null], card: [(r) => r.has_card, (r) => r.has_card || !r.cash], history: [(r) => r.has_history] };
  const noPrice = new Set((Array.isArray(body.no_price) ? body.no_price : []).map((n) => String(n).toLowerCase()));
  FIELDS.price[1] = (r) => !noPrice.has(String(r.name).toLowerCase());
  const fields = Object.fromEntries(Object.entries(FIELDS).map(([k, [has, applies = () => true]]) => { const app = rows.filter(applies); return [k, { have: app.filter(has).length, total: app.length }]; }));
  const part = (has, idOf = (r) => r.id) => { const miss = rows.filter((r) => !has(r)); return { have: rows.length - miss.length, total: rows.length, ids: miss.map(idOf).filter((x) => x != null), no_id: miss.filter((r) => idOf(r) == null).length }; };
  return {
    scope: { top: top || null, sub: sub || null }, total: rows.length, fields,
    icon: part((r) => !!r.icon_url),
    price: (() => { const skip = rows.filter((r) => noPrice.has(String(r.name).toLowerCase())).length, p = part((r) => r.usual != null || r.untraded || noPrice.has(String(r.name).toLowerCase())); return { ...p, untraded: rows.filter((r) => r.untraded).length, have: p.have - skip, total: p.total - skip, skip }; })(),
    history: part((r) => r.has_history),
    card: (() => { const p = part((r) => r.has_card || r.cash, (r) => r.meowdb_id), skip = rows.filter((r) => r.cash && !r.has_card).length; return { ...p, have: p.have - skip, total: p.total - skip, skip }; })(),
  };
}

export const hubDbRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/hub/tree", summary: "Items grouped as the game groups them, with counts.", handler: (req, res, c) => {
    const { send, db } = c;
    const rows = db.prepare("SELECT id, name, category, site_category, site_sub FROM items").all();
    const tree = new Map();
    for (const r of rows) { const pl = placeOf(r); const t = tree.get(pl.top) || { name: pl.top, count: 0, subs: new Map() }; t.count++; const k = pl.sub || "(none)"; const s = t.subs.get(k) || { name: pl.sub, group: pl.group, count: 0 }; s.count++; t.subs.set(k, s); tree.set(pl.top, t); }
    const order = [...TOPS, "Other"];
    return send(req, res, 200, { total: rows.length, tops: [...tree.values()].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)).map((t) => ({ name: t.name, count: t.count, subs: [...t.subs.values()].sort((a, b) => b.count - a.count) })) });
  } })
  .add({ method: "GET", path: "/api/hub/items", summary: "Items (top, sub, q, job, lvmin, lvmax, only, sort, dir; paged).", handler: (req, res, c) => {
    const { send, db, url } = c;
    const q = url.searchParams;
    const top = q.get("top"), sub = q.get("sub"), text = (q.get("q") || "").toLowerCase().trim(), job = q.get("job"), minLv = Number(q.get("lvmin")) || 0, maxLv = Number(q.get("lvmax")) || 0;
    const only = q.get("only"), sort = q.get("sort") || "name", dir = q.get("dir") === "desc" ? -1 : 1;
    let rows = memo.get("hub-items-base", { ttl: 30000 }, () => {
    const stats = new Map();
    for (const s of db.prepare("SELECT name_key, stat, value FROM item_stats WHERE stat IN ('req_level','npc_price','npc_sell_back_per_unit','nx_price') ORDER BY source").all()) { const o = stats.get(s.name_key) || {}; if (s.value != null) o[s.stat] = s.value; stats.set(s.name_key, o); }
    const key = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const cards = new Set(db.prepare("SELECT item_id FROM cards").all().map((c) => c.item_id));
    const hist = new Set(db.prepare("SELECT DISTINCT item_id FROM market_snapshots").all().map((c) => c.item_id));
    return db.prepare(`SELECT ${cols("items")} FROM items`).all().map((r) => fillOne(db, r)).map((r) => ({ ...toRow(r, { npc_price: gameNpcPrice(db, r) ?? undefined, ...stats.get(key(r.name)) }), has_card: cards.has(r.meowdb_id ?? -1) || cards.has(r.id), has_history: hist.has(r.id) })).map(markUntraded(untradedIds(db)));
    }).value.slice();   // a copy: the sort below must not reorder the shared list
    if (top) rows = rows.filter((r) => r.top === top);
    if (sub) rows = rows.filter((r) => matchesSub(r, sub));
    if (text)rows = rows.filter((r) => r.name.toLowerCase().includes(text));
    if (job) rows = rows.filter((r) => String(r.job ?? "").split("/").includes(job));   // "Warrior/Thief" is both
    if (minLv) rows = rows.filter((r) => r.level != null && r.level >= minLv);
    if (maxLv) rows = rows.filter((r) => r.level != null && r.level <= maxLv);
    if (only === "priced") rows = rows.filter((r) => r.usual != null);
    if (only === "icon") rows = rows.filter((r) => r.icon_url);
    if (only === "noicon") rows = rows.filter((r) => !r.icon_url);
    if (only === "noprice") rows = rows.filter((r) => r.usual == null);
    if (only === "untraded") rows = rows.filter((r) => r.untraded);
    if (only === "card") rows = rows.filter((r) => r.has_card);
    rows.sort((a, b) => { const x = a[sort], y = b[sort]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir; });
    const pg = paged(rows, url, { loopback: isHost(clientAddress(req)), declared: HUB_ITEM_FIELDS, defaultLimit: 100, maxLoopback: 5000, maxRemote: 100 });
    return send(req, res, 200, { total: pg.total, offset: Number(q.get("offset")) || 0, items: pg.items.map((r) => (r.name === undefined ? r : { ...r, name: displayName(r.name) })), next_cursor: pg.next_cursor });
  } })
  .add({ method: "GET", path: "/api/hub/gaps", summary: "What a category is missing, with the ids to fetch (?top=&sub=).", handler: (req, res, c) => c.send(req, res, 200, gaps(c.db, c.url, {})) })
  .add({ method: "POST", path: "/api/hub/gaps", summary: "The same for exactly the rows sent: { ids, names, no_price, top, sub }.", limit: GAPS_LIMIT, body: noBody, handler: (req, res, c) => c.send(req, res, 200, gaps(c.db, c.url, c.body ?? {})) })
  .add({ method: "GET", path: "/api/hub/item/:id(\\d+)", summary: "Everything the hub knows about one item.", handler: (req, res, c) => {
    const { send, db } = c;
    const id = Number(c.params.id);
    const r = db.prepare(`SELECT ${cols("items")} FROM items WHERE id = ?`).get(id);
    if (!r) return send(req, res, 404, { error: "no such item" });
    const key = String(r.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const stats = {};
    // stats that point at this item (item_stats.item_id), else the ones filed under its name
    let statRows; try { statRows = db.prepare("SELECT stat, value, raw, source, status, captured_at FROM item_stats WHERE item_id = ? OR (item_id IS NULL AND name_key = ?) ORDER BY source").all(id, key); } catch { statRows = db.prepare("SELECT stat, value, raw, source, status, captured_at FROM item_stats WHERE name_key = ? ORDER BY source").all(key); }
    for (const s of fromGameOnly(r.game_id != null && !!gameRecordOf(db, r.game_id), statRows)) (stats[s.stat] ||= []).push({ value: s.value, raw: s.raw, source: s.source, status: s.status, captured_at: s.captured_at });
    let card = null;
    const cardRow = db.prepare("SELECT json FROM cards WHERE item_id = ? OR LOWER(name) = LOWER(?) LIMIT 1").get(r.meowdb_id ?? id, r.name);
    if (cardRow) card = JSON.parse(cardRow.json);
    const scan = db.prepare("SELECT id, captured_at, window_label, listing_count FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1").get(id) || null;
    const lst = scan ? db.prepare("SELECT price, slots, listed_at, channel, room, shop, shop_title, map_name, stats_json FROM listings WHERE scan_id = ? AND price > 0 ORDER BY price LIMIT 25").all(scan.id).map((l) => ({ ...l, stats: l.stats_json ? JSON.parse(l.stats_json) : {}, stats_json: undefined })) : [];
    const snaps = db.prepare(`SELECT ${cols("market_snapshots")} FROM market_snapshots WHERE item_id = ? ORDER BY captured_at`).all(id);
    const sales = db.prepare("SELECT sold_at, price, qty, shop, shop_title, channel, room, map_name FROM sales WHERE item_id = ? ORDER BY sold_at DESC LIMIT 100").all(id);
    const daily = db.prepare("SELECT day, source, median, low, high, n FROM daily_prices WHERE item_id = ? ORDER BY day").all(id);
    const prices = db.prepare("SELECT source, captured_at, usual, listed, sold, trend_pct AS trend FROM price_points WHERE item_id = ? ORDER BY captured_at DESC LIMIT 60").all(id).map(credited);
    return send(req, res, 200, {
      item: { ...toRow(r), name: displayName(r.name), raw: r }, record: (() => { try { return itemRecord(db, { hub: id }); } catch { return null; } })(), stats, card, scan, listings: lst, snapshots: snaps, sales, price_points: prices, daily_prices: daily, meowdb_market: marketOf(db, id), mesowatch_market: mesowatchOf(db, id),
      links: { cozy: `https://cozy.markets/items/${id}`, meowdb: r.meowdb_id || card ? `https://meowdb.com/msclassic/item-db/${r.meowdb_id ?? card?.item_id ?? id}` : null },
    });
  } });

export async function routeHubDb(req, res, p, url, { db, send, DATA, readBody }) {
  if (!p.startsWith("/api/hub/")) return null;
  keepLegacyBody(req, p, readBody, [["/api/hub/gaps", GAPS_LIMIT]]);
  return (await hubDbRoutes.dispatch(req, res, p, { db, send, DATA, url })) ? true : null;
}
