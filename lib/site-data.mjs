// ROADMAP D7: data the extension reads from cozy.markets pages and posts as inert fields (no page copies).
//  - item sources (monsters, crates, NPC shops, quests: the page's own /api/items/<id>/sources answer)
//  - item history days (the page's own /trade-api/history/items/<id>?days=365 answer, one row per day)
//  - deals (the /deals page rows) and shop stock (a /shops/<name> page) and the /market pulse numbers
// Privacy: no player or shop name is accepted, stored or returned here. The deals and shop readers drop the seller, the shop title and the shop key.
// Everything is hostile data: types, ranges and lengths are checked, unknown keys are dropped, unknown items are counted and never guessed.
import { knownItemId } from "./db.mjs";

export const MAX_SOURCES = 200, MAX_HISTORY_DAYS = 400, MAX_DEALS = 200, MAX_SHOP_ROWS = 300;
const MAX_MESOS = 1e13;
export const SOURCE_KINDS = ["monster", "crate", "npc", "shop", "quest", "other"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const int = (v, max = MAX_MESOS) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_MESOS ? v : null);
const text = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) || null : null);
const room = (v) => int(v, 100);
const isDay = (d) => typeof d === "string" && DAY.test(d) && new Date(Date.parse(d + "T00:00:00Z")).toISOString().slice(0, 10) === d;

/** The hub item for a cozy.markets item id, or null. */
const resolve = (db, id) => (Number.isSafeInteger(id) && id > 0 ? knownItemId(db, id) : null);

/** Where an item comes from. Replaces the item's earlier list of the same kinds (the page's list is the current truth). */
export function fileItemSources(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, rejected: 0, unmatched: false };
  const id = resolve(db, body?.item);
  if (id == null) { out.unmatched = true; return out; }
  const at = new Date(now).toISOString();
  const rows = [];
  for (const r of Array.isArray(body?.sources) ? body.sources.slice(0, MAX_SOURCES) : []) {
    const kind = SOURCE_KINDS.includes(r?.kind) ? r.kind : null, ref = text(String(r?.ref ?? ""), 40), name = text(r?.name, 120);
    if (!kind || !ref || !name || !/^[\w.-]+$/.test(ref)) { out.rejected++; continue; }
    const maps = (Array.isArray(r.maps) ? r.maps.slice(0, 12) : []).map((m) => ({ name: text(m?.name, 80), region: text(m?.region, 80) })).filter((m) => m.name);
    rows.push([id, kind, ref, name, int(r.level, 300), maps.length ? JSON.stringify(maps) : null, int(r.score, 1000), at]);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    if (rows.length) {
      const kinds = [...new Set(rows.map((r) => r[1]))];
      db.prepare(`DELETE FROM item_drop_sources WHERE item_id = ? AND kind IN (${kinds.map(() => "?").join(",")})`).run(id, ...kinds);
      const put = db.prepare("INSERT OR REPLACE INTO item_drop_sources (item_id, kind, ref, name, level, maps_json, score, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const r of rows) { put.run(...r); out.filed++; }
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/** The stored source rows of one item (declared fields only). */
export function itemSources(db, itemId) {
  return db.prepare("SELECT kind, ref, name, level, maps_json, score, seen_at FROM item_drop_sources WHERE item_id = ? ORDER BY kind, score DESC, name LIMIT 200").all(itemId)
    .map((r) => ({ kind: r.kind, ref: r.ref, name: r.name, level: r.level, maps: r.maps_json ? JSON.parse(r.maps_json) : [], score: r.score, seen_at: r.seen_at }));
}

/** Daily market numbers of one item. The newest read of a day replaces the earlier one (today changes through the day). */
export function fileItemHistory(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, rejected: 0, unmatched: false };
  const id = resolve(db, body?.item);
  if (id == null) { out.unmatched = true; return out; }
  const at = new Date(now).toISOString(), today = at.slice(0, 10);
  const put = db.prepare(`INSERT INTO item_history_days (item_id, day, sales, volume, listings, low, listed_median, sold_median, usual, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_id, day) DO UPDATE SET sales = excluded.sales, volume = excluded.volume, listings = excluded.listings, low = excluded.low, listed_median = excluded.listed_median,
    sold_median = excluded.sold_median, usual = excluded.usual, captured_at = excluded.captured_at`);
  const seen = new Set();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const d of Array.isArray(body?.days) ? body.days.slice(0, MAX_HISTORY_DAYS) : []) {
      if (!isDay(d?.day) || d.day > today || d.day < "2026-10-06" || seen.has(d.day)) { out.rejected++; continue; }
      seen.add(d.day);
      put.run(id, d.day, int(d.sales), int(d.volume), int(d.listings), num(d.low), num(d.listed_median), num(d.sold_median), num(d.usual), at);
      out.filed++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

export function itemHistory(db, itemId, limit = 400) {
  return db.prepare("SELECT day, sales, volume, listings, low, listed_median, sold_median, usual FROM item_history_days WHERE item_id = ? ORDER BY day DESC LIMIT ?")
    .all(itemId, Math.max(1, Math.min(MAX_HISTORY_DAYS, limit))).reverse();
}

const tagsOf = (v) => (Array.isArray(v) ? v.slice(0, 12).map((t) => text(t, 40)).filter(Boolean) : []);

/** The deals list: one row per deal without the seller. A deal seen again is not stored twice (signature). */
export function fileDeals(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, kept: 0, rejected: 0, unmatched: 0 };
  const at = new Date(now).toISOString(), day = at.slice(0, 10);
  const put = db.prepare("INSERT OR IGNORE INTO market_deals (sig, item_id, price, usual, pct_below, channel, room, tags_json, day, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of Array.isArray(body?.rows) ? body.rows.slice(0, MAX_DEALS) : []) {
      const price = int(r?.price), id = resolve(db, r?.item);
      if (!price || price < 1) { out.rejected++; continue; }
      if (id == null) { out.unmatched++; continue; }
      const usual = int(r.usual), pct = num(r.pct_below), ch = room(r.channel), rm = room(r.room), tags = tagsOf(r.tags);
      const sig = [id, price, ch, rm, tags.join(",")].join("|") + "|" + day;
      if (Number(put.run(sig, id, price, usual, pct, ch, rm, tags.length ? JSON.stringify(tags) : null, day, at).changes)) out.filed++; else out.kept++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/** One shop page's stock, with no shop title, owner or key: item, quantity, price and where. Stored once per item, price, quantity, place and day. */
export function fileShop(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, kept: 0, rejected: 0, unmatched: 0 };
  const at = new Date(now).toISOString(), day = at.slice(0, 10);
  const ch = room(body?.channel), rm = room(body?.room);
  const put = db.prepare("INSERT OR IGNORE INTO shop_stock (sig, item_id, qty, price, fm, channel, room, day, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of Array.isArray(body?.rows) ? body.rows.slice(0, MAX_SHOP_ROWS) : []) {
      const price = int(r?.price), qty = int(r?.qty, 1e6), id = resolve(db, r?.item);
      if (!price || price < 1 || !qty || qty < 1) { out.rejected++; continue; }
      if (id == null) { out.unmatched++; continue; }
      const sig = [id, qty, price, ch, rm].join("|") + "|" + day;
      if (Number(put.run(sig, id, qty, price, int(r.fm), ch, rm, day, at).changes)) out.filed++; else out.kept++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/** The /market page's "today" numbers; stored at most once per hour. */
export function filePulse(db, body, now = Date.now()) {
  const hour = new Date(now).toISOString().slice(0, 13);
  const r = db.prepare("INSERT OR IGNORE INTO market_pulse (hour, listings_seen, shops_scanned, sales_spotted, deals_under_fm, captured_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(hour, int(body?.listings), int(body?.shops), int(body?.sales), int(body?.deals), new Date(now).toISOString());
  return { ok: true, filed: Number(r.changes), kept: Number(r.changes) ? 0 : 1 };
}

/** The newest deals, newest first, declared fields only (no seller). */
export function recentDeals(db, limit = 50) {
  return db.prepare("SELECT d.item_id, i.name, d.price, d.usual, d.pct_below, d.channel, d.room, d.tags_json, d.captured_at FROM market_deals d LEFT JOIN items i ON i.id = d.item_id ORDER BY d.captured_at DESC, d.sig LIMIT ?")
    .all(Math.max(1, Math.min(200, limit))).map((r) => ({ item: r.item_id, name: r.name, price: r.price, usual: r.usual, pct_below: r.pct_below, channel: r.channel, room: r.room, tags: r.tags_json ? JSON.parse(r.tags_json) : [], captured_at: r.captured_at }));
}

/** The newest shop-stock rows seen for one item (no shop identity), at most 50. */
export function itemShopStock(db, itemId, limit = 50) {
  return db.prepare("SELECT qty, price, fm, channel, room, day FROM shop_stock WHERE item_id = ? ORDER BY captured_at DESC, sig LIMIT ?").all(itemId, Math.max(1, Math.min(50, limit)))
    .map((r) => ({ qty: r.qty, price: r.price, fm: r.fm, channel: r.channel, room: r.room, day: r.day }));
}
