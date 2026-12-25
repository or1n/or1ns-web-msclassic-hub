// Pre-scrolled versions of items as the market lists them now (one variant per stats and slots left), for Sin Builder in one call.
// Only the last 6 hours count; impossible states, unscrolled copies, mistakes and bait are dropped; the price to buy at comes from the last hour.
import { isFresh } from "../../../../shared/js/fresh-listings.mjs";
import { statKey } from "./db.mjs";
import { notFlaggedSql, sigOf } from "./listing-flags.mjs";
import { quantile, WINDOWS } from "./stats.mjs";

const KEYS = ["watk", "luk", "dex", "str", "int", "wdef", "mdef", "acc", "avoid", "speed", "jump"];
const RANGE_KEY = { critDmg: "critDamage" };
const PCT = (k) => k === "critDmg" || k === "critRate";
const MAX_VARIANTS = 12;

/** Every stat above the item's own drop maximum must come from scrolls, each using a slot: gain <= used slots x the biggest gain of one scroll. */
function possible(cell, item, facts, gains) {
  const maxSlots = facts.slots ?? item.slots;
  if (maxSlots == null) return true;
  if (cell.slots > maxSlots) return false;
  const used = maxSlots - cell.slots;
  for (const [k, v] of Object.entries(cell.base)) {
    const rk = RANGE_KEY[k] || k;
    const dropMax = facts[`range_${rk}_max`] ?? facts[rk] ?? (item.base?.[k] != null ? (PCT(k) ? item.base[k] * 100 : item.base[k]) : 0);
    const extra = (PCT(k) ? v * 100 : v) - dropMax;
    if (!(extra > 1e-9)) continue;
    const best = (gains[item.slot]?.[k] ?? 0) * (PCT(k) ? 100 : 1);
    if (!(best > 0) || Math.ceil(extra / best - 1e-9) > used) return false;
  }
  return true;
}
const isClean = (cell, item, facts) => {
  const maxSlots = facts.slots ?? item.slots;
  if (maxSlots == null || cell.slots !== maxSlots) return false;
  return Object.entries(cell.base).every(([k, v]) => { const rk = RANGE_KEY[k] || k, dropMax = facts[`range_${rk}_max`] ?? facts[rk]; return dropMax != null && (PCT(k) ? v * 100 : v) <= dropMax + 1e-9; });
};

function variantsOf(listings, item, facts, gains, now) {
  const day = listings.filter((l) => isFresh(l, WINDOWS.buyH * 60, now) && l.price > 0);
  const maxSlots = Math.max(0, ...day.map((l) => l.slots).filter(Number.isFinite));
  const clean = day.filter((l) => l.slots === maxSlots).map((l) => l.price);
  const floor = clean.length >= 2 ? quantile(clean, 0.5) * 0.6 : 0;   // a scrolled copy never really sells far below a clean one
  const cells = new Map();
  for (const l of day) {
    const st = l.stats;
    if (!Number.isFinite(l.slots)) continue;
    const base = {};
    for (const k of KEYS) if (Number.isFinite(st[k])) base[k] = st[k];
    if (Number.isFinite(st.critDamage)) base.critDmg = st.critDamage / 100;
    if (Number.isFinite(st.critRate)) base.critRate = st.critRate / 100;
    if (!Object.keys(base).length) continue;
    const key = JSON.stringify([base, l.slots]);
    (cells.get(key) || cells.set(key, { base, slots: l.slots, rows: [] }).get(key)).rows.push(l);
  }
  const out = [];
  for (const c of cells.values()) {
    if (!possible(c, item, facts, gains) || isClean(c, item, facts)) continue;
    const med = quantile(c.rows.map((r) => r.price), 0.5);
    const sane = c.rows.filter((r) => r.price >= med * 0.5 && r.price <= med * 3 && r.price >= floor);
    if (sane.length < 2) continue;
    const hour = sane.filter((r) => isFresh(r, WINDOWS.merchH * 60, now)), use = hour.length ? hour : sane;
    const cheap = [...use].sort((x, y) => x.price - y.price)[0];
    out.push({ cleanBase: Object.fromEntries(Object.keys(c.base).map((k) => { const v = facts[RANGE_KEY[k] || k]; return [k, v == null ? 0 : PCT(k) ? v / 100 : v]; })),
      base: c.base, slots: c.slots, price: Math.round(quantile(use.map((r) => r.price), 0.25)), n: sane.length, freshN: hour.length,
      listing: { sig: sigOf(cheap), price: cheap.price, listed_at: cheap.listed_at ?? null, channel: cheap.channel ?? null, room: cheap.room ?? null, map_name: cheap.map_name ?? null, shop: cheap.shop ?? null, shop_title: cheap.shop_title ?? null } });
  }
  const main = item.slot === "claw" || item.slot === "gloves" ? "watk" : "luk";
  return out.sort((a, b) => (b.base[main] ?? 0) - (a.base[main] ?? 0) || a.price - b.price).slice(0, MAX_VARIANTS);
}

/**
 * @param {any} db @param {{ items: { hubId: number, slot: string, slots?: number | null, base?: Record<string, number> }[], gains: Record<string, Record<string, number>> }} q
 * @returns {Record<number, { name: string, variants: any[] }>}
 */
export function sinVariants(db, { items, gains }, { now = Date.now() } = {}) {
  const itemQ = db.prepare("SELECT id, name FROM items WHERE id = ?"), scanQ = db.prepare("SELECT id FROM scans WHERE item_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1");
  const rowsQ = db.prepare(`SELECT l.price, l.slots, l.stats_json, l.listed_at, l.channel, l.room, l.shop, l.shop_title, l.map_name FROM listings l WHERE l.scan_id = ? AND l.price > 0 AND ${notFlaggedSql("l")} ORDER BY l.price LIMIT 2000`);
  const factQ = db.prepare("SELECT stat, value FROM item_stats WHERE name_key = ? AND value IS NOT NULL ORDER BY (source = 'cozy.markets')");
  const out = {};
  for (const it of items) {
    const row = itemQ.get(it.hubId), scan = row && scanQ.get(it.hubId);
    if (!row || !scan) continue;
    const facts = {};
    for (const f of factQ.all(statKey(db, row.name, row.id))) facts[f.stat] = f.value;
    const listings = rowsQ.all(scan.id).map((l) => { let stats = {}; try { stats = JSON.parse(l.stats_json || "{}"); } catch { /* bad row */ } return { ...l, slots: l.slots ?? stats.slots ?? null, stats }; });
    const variants = variantsOf(listings, it, facts, gains || {}, now);
    if (variants.length) out[it.hubId] = { name: row.name, variants };
  }
  return out;
}
