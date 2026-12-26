// NX Ledger (ROADMAP D4): one price per Cash Shop item per day, kept in `nx_ledger_days` (migration m23).
// A day is written once and never replaced (INSERT OR IGNORE on item_id + day), so the daily snapshot and a later backfill can never fetch or store a day twice.
//  - snapshotToday: the hub's own snapshot of every Cash item's usual price (from `items`, which the price scans keep current). Runs hourly, adds only what today lacks.
//  - backfillPlan:  which days each Cash item still lacks since the game's release, as ranges. The extension job "nx-history" reads only those days from cozy.markets.
//  - fileHistory:   an inert capture: the extension posts the days it read; every value is checked here, nothing is run, unknown items are counted and never guessed.
//  - portfolioValue: your holdings valued per day from the stored rows (the maths stays on the server).
// Everything that arrives in a capture is hostile data: types, ranges and lengths are checked, unknown keys are dropped.

export const RELEASE_DAY = "2026-10-06";   // MapleStory Classic came out on 6 October 2026: nothing earlier belongs to this game
export const MAX_DAYS_PER_CAPTURE = 400;
export const MAX_PRICE = 1e13;
export const BACKFILL_SOURCE = "cozy.markets";

// Cash items are filed by the site's category (Cash); `category` is often the kind (Hat, Cape...), so every query below asks for both.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_DAY = 86_400_000;
const dayMs = (d) => Date.parse(d + "T00:00:00Z");
const isDay = (d) => typeof d === "string" && DAY.test(d) && Number.isFinite(dayMs(d)) && new Date(dayMs(d)).toISOString().slice(0, 10) === d;
const addDays = (d, n) => new Date(dayMs(d) + n * MS_DAY).toISOString().slice(0, 10);
export const dayOf = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

/**
 * The hub's daily snapshot: today's usual price of every Cash item that has one and no row for today yet.
 * @param {any} db @param {number} [now]
 * @returns {{ day: string, added: number }}
 */
export function snapshotToday(db, now = Date.now()) {
  const day = dayOf(now), at = new Date(now).toISOString();
  const r = db.prepare(`INSERT OR IGNORE INTO nx_ledger_days (item_id, day, price, source, captured_at)
    SELECT id, ?, usual, 'hub', ? FROM items WHERE (category = 'Cash' OR site_category = 'Cash') AND usual > 0 AND usual <= ?`).run(day, at, MAX_PRICE);
  mergeMeowdbDays(db, now);   // meowdb's days fill the gaps, then the snapshot answer stays as it was
  return { day, added: Number(r.changes) };
}

/**
 * Copies meowdb's daily median (daily_prices, source 'meowdb') of Cash items into the ledger as source 'meowdb', only for days the ledger
 * has no row for (first reading wins: cozy.markets and the hub's own snapshots are never overwritten). Idempotent.
 * @param {any} db @param {number} [now] @returns {number} days added
 */
export function mergeMeowdbDays(db, now = Date.now()) {
  const today = dayOf(now), at = new Date(now).toISOString();
  try {
    const r = db.prepare(`INSERT OR IGNORE INTO nx_ledger_days (item_id, day, price, source, captured_at)
      SELECT d.item_id, d.day, d.median, 'meowdb', ? FROM daily_prices d JOIN items i ON i.id = d.item_id
      WHERE d.source = 'meowdb' AND (i.category = 'Cash' OR i.site_category = 'Cash') AND d.day >= ? AND d.day < ? AND d.median >= 1 AND d.median <= ?`).run(at, RELEASE_DAY, today, MAX_PRICE);
    return Number(r.changes);
  } catch { return 0; /* daily_prices missing (fresh test database) */ }
}

/** Compress a sorted list of days into [from, to] ranges of consecutive days. */
export function toRanges(days) {
  const out = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d; else out.push([d, d]);
  }
  return out;
}

/**
 * Per Cash item the days since release (to yesterday: today belongs to the snapshot) that have no row yet, as at most `maxRanges` ranges.
 * An item with nothing missing is left out, so a job that follows this list never asks for a stored day.
 * @param {any} db @param {{ now?: number, limit?: number, maxRanges?: number }} [o]
 */
export function backfillPlan(db, { now = Date.now(), limit = 500, maxRanges = 8 } = {}) {
  const today = dayOf(now), last = addDays(today, -1);
  const items = db.prepare(`SELECT id, name, game_id FROM items WHERE (category = 'Cash' OR site_category = 'Cash') AND usual > 0 ORDER BY id`).all(), cap = Math.max(1, Math.min(2000, limit));
  const have = new Map();
  const floor = new Map();   // the first day cozy.markets itself returned per item: the site holds nothing earlier, so those days are not asked for again
  for (const r of db.prepare("SELECT item_id, day, source FROM nx_ledger_days WHERE day >= ? AND day <= ?").all(RELEASE_DAY, last)) {
    if (r.source === BACKFILL_SOURCE && (!floor.has(r.item_id) || r.day < floor.get(r.item_id))) floor.set(r.item_id, r.day);
    let s = have.get(r.item_id); if (!s) have.set(r.item_id, (s = new Set())); s.add(r.day);
  }
  const all = []; for (let d = RELEASE_DAY; d <= last; d = addDays(d, 1)) all.push(d);
  const plan = [];
  for (const it of items) {
    if (plan.length >= cap) break;
    const s = have.get(it.id), fl = floor.get(it.id) ?? "", missing = (s ? all.filter((d) => !s.has(d)) : all).filter((d) => d > fl);
    if (!missing.length) continue;
    plan.push({ id: it.id, name: it.name, game_id: it.game_id ?? null, stored: s ? s.size : 0, missing: missing.length, need: toRanges(missing).slice(0, maxRanges) });
  }
  return { today, release: RELEASE_DAY, items: plan };
}

/**
 * Files the days an extension job read for one Cash item. Inert: the body is only data. The item must exist and be a Cash item; days before the
 * release or after today and prices that are not whole numbers in range are dropped; a stored day is kept as it is.
 * @param {any} db @param {any} body { item?: number (hub item id), game_id?: number, days: [{ day, price }] } @param {number} [now]
 */
export function fileHistory(db, body, now = Date.now()) {
  const out = { ok: true, filed: 0, kept: 0, rejected: 0, unmatched: false };
  const today = dayOf(now), at = new Date(now).toISOString();
  const id = Number.isSafeInteger(body?.item) && body.item > 0 ? body.item : null;
  const gid = Number.isSafeInteger(body?.game_id) && body.game_id > 0 ? body.game_id : null;
  const row = id ? db.prepare(`SELECT id FROM items WHERE id = ? AND (category = 'Cash' OR site_category = 'Cash')`).get(id)
    : gid ? db.prepare(`SELECT id FROM items WHERE game_id = ? AND (category = 'Cash' OR site_category = 'Cash') ORDER BY id LIMIT 1`).get(gid) : null;
  if (!row) { out.unmatched = true; return out; }
  const days = Array.isArray(body?.days) ? body.days.slice(0, MAX_DAYS_PER_CAPTURE) : [];
  const put = db.prepare("INSERT OR IGNORE INTO nx_ledger_days (item_id, day, price, source, captured_at) VALUES (?, ?, ?, ?, ?)");
  const seen = new Set();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const d of days) {
      const day = d?.day, price = d?.price;
      if (!isDay(day) || day < RELEASE_DAY || day >= today || !Number.isSafeInteger(price) || price < 1 || price > MAX_PRICE || seen.has(day)) { out.rejected++; continue; }
      seen.add(day);
      if (Number(put.run(row.id, day, price, BACKFILL_SOURCE, at).changes)) out.filed++; else out.kept++;
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  return out;
}

/** The stored days of one item, oldest first. */
export function itemDays(db, itemId, { from = RELEASE_DAY, to = "9999-12-31", limit = 400 } = {}) {
  return db.prepare("SELECT day, price, source FROM nx_ledger_days WHERE item_id = ? AND day >= ? AND day <= ? ORDER BY day DESC LIMIT ?")
    .all(itemId, from, to, Math.max(1, Math.min(MAX_DAYS_PER_CAPTURE, limit))).reverse().map((r) => ({ day: r.day, price: r.price, source: r.source }));
}

/**
 * Your holdings valued per day: each day's price of an item is its newest stored price up to that day (a gap carries the last price forward),
 * an item counts from `since` (the day it was bought) and from its first stored price on. Holdings that are not Cash items are returned in `unmatched`.
 * Each day also says how many lines were `held` then, so a day priced only in part is not read as the whole worth.
 * @param {any} db @param {Array<{ name: string, qty: number, since?: string | null }>} holdings @param {{ from?: string }} [o]
 */
export function portfolioValue(db, holdings, { from = RELEASE_DAY } = {}) {
  // one name can be two rows (a site's own number and the game id): the one with the most stored days is the history
  const byName = db.prepare(`SELECT id FROM items WHERE (category = 'Cash' OR site_category = 'Cash') AND name = ? COLLATE NOCASE ORDER BY (SELECT COUNT(*) FROM nx_ledger_days d WHERE d.item_id = items.id) DESC, id LIMIT 1`);
  const per = [], unmatched = [];
  for (const h of holdings) {
    const it = byName.get(String(h.name).replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'"));   // the game's curly quotes, the sites' straight ones
    if (!it) { unmatched.push(h.name); continue; }
    per.push({ id: it.id, qty: h.qty, since: h.since && isDay(h.since) ? h.since : null });
  }
  const rows = new Map();
  const q = db.prepare("SELECT day, price FROM nx_ledger_days WHERE item_id = ? AND day >= ? ORDER BY day DESC LIMIT ?");
  const days = new Set();
  for (const p of per) {
    // start one price earlier than `from` is not needed: a range starts at its first stored day
    const list = q.all(p.id, from, MAX_DAYS_PER_CAPTURE).reverse(); rows.set(p.id + ":" + p.qty + ":" + (p.since || ""), list);
    for (const r of list) days.add(r.day);
  }
  const ordered = [...days].sort().slice(-MAX_DAYS_PER_CAPTURE);
  const state = per.map((p) => ({ p, list: rows.get(p.id + ":" + p.qty + ":" + (p.since || "")), i: 0, price: null }));
  const series = [];
  for (const day of ordered) {
    let value = 0, priced = 0;
    const held = state.filter((s) => !s.p.since || day >= s.p.since).length + unmatched.length;
    for (const s of state) {
      while (s.i < s.list.length && s.list[s.i].day <= day) { s.price = s.list[s.i].price; s.i++; }
      if (s.price == null || (s.p.since && day < s.p.since)) continue;
      value += s.price * s.p.qty; priced++;
    }
    if (priced) series.push({ day, value, items: priced, held });
  }
  return { first: series[0]?.day ?? null, last: series[series.length - 1]?.day ?? null, series, unmatched };
}
