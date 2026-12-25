// Every clean observation of one item the hub holds, for the stat-variant tables: asks from every scan of the last `days` days
// (the same listing seen in many scans counts once) and every sale with stats (cozy.markets and meso.watch). Base stats are cozy.markets'
// item data, with meowdb.com filling the stats cozy does not give.
import { notSuspectSql } from "./price-check.mjs";
import { statKey } from "./db.mjs";
import { mergeBase, normStats, variantBook } from "../formulas/scroll/variants.mjs";

const VARIANT_STATS = ["watk", "matk", "str", "dex", "int", "luk", "acc", "avoid", "speed", "jump", "critRate", "critDamage"];

export function variantData(db, itemId, { stat = null, days = 30, withObs = false } = {}) {
  const item = db.prepare("SELECT id, name, category, level, usual FROM items WHERE id = ?").get(itemId);
  if (!item) return null;
  const key = statKey(db, item.name, item.id), plain = key.split("#")[0];
  const cozy = {}, meow = {};
  for (const r of db.prepare("SELECT stat, value, source FROM item_stats WHERE name_key IN (?, ?)").all(key, plain)) {
    if (r.value == null) continue;
    if (r.source === "cozy.markets") cozy[r.stat] = r.value; else if (r.source === "meowdb.com") meow[r.stat] = r.value;
  }
  const base = mergeBase(cozy, meow);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const obs = [], seen = new Set();
  const gone = new Set(db.prepare("SELECT sig FROM listing_flags WHERE item_id = ?").all(itemId).map((f) => f.sig));
  for (const l of db.prepare(`SELECT l.price, l.listed_at, l.channel, l.room, l.slots, l.stats_json, s.captured_at FROM listings l JOIN scans s ON s.id = l.scan_id
      WHERE l.item_id = ? AND l.price > 0 AND s.captured_at >= ? ORDER BY s.captured_at DESC`).all(itemId, since)) {
    const sig = `${l.price}|${l.listed_at}|${l.channel}|${l.room}`; if (seen.has(sig) || gone.has(sig)) continue; seen.add(sig);   /* gone: marked unavailable */
    let st = {}; try { st = normStats(JSON.parse(l.stats_json || "{}")); } catch { /* bad row */ }
    if (st.slots == null && l.slots != null) st.slots = l.slots;
    obs.push({ price: l.price, stats: st, kind: "ask", at: l.captured_at });
  }
  for (const s of db.prepare(`SELECT price, sold_at, stats_json FROM sales WHERE item_id = ? AND stats_json IS NOT NULL AND ${notSuspectSql(db, "sales")}`).all(itemId)) {
    let st = {}; try { st = normStats(JSON.parse(s.stats_json)); } catch { continue; }
    obs.push({ price: s.price, stats: st, kind: "sold", at: s.sold_at });
  }
  // the stats worth a variant table: those the base item has (or, for a stat the base lacks, the main scroll stat asked for)
  // also a stat the base lacks when the market shows it on this item (gloves scrolled for W.ATK: Dark Cleave with 2-3 W.ATK), so
  // every way the item is sold is priced
  const scrolledTo = (k) => obs.filter((o) => Number(o.stats[k]) > (Number(base.stats[k]) || 0)).length >= 5;
  const stats = stat ? [stat] : VARIANT_STATS.filter((k) => base.stats[k] > 0 || scrolledTo(k));
  const slots = base.stats.slots;
  const books = Number.isFinite(slots) ? Object.fromEntries(stats.map((k) => [k, variantBook(obs, { base: base.stats, stat: k, slots })])) : {};
  return { item, base: base.stats, baseSource: base.source, days, observations: { asks: obs.filter((o) => o.kind === "ask").length, sold: obs.filter((o) => o.kind === "sold").length }, books,
    ...(withObs ? { obs: obs.map((o) => ({ price: o.price, kind: o.kind, slots: o.stats.slots ?? null, stats: o.stats })) } : {}) };
}
