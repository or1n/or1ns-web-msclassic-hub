// /api/hunt (Sin Builder's bargain hunt) on the shared engine: one stat, a category, a minimum; the rows keep the shape the app already reads
// (value, minutes_ago, sig, plain stats ...). The maths are lib/hunt-stats.mjs, the same engine as the extension's Hunt tab.
import { huntStats } from "./hunt-stats.mjs";

/** @param {any} db @param {{ category: string, stat?: string, min?: number, rules?: Array<{ stat: string, op?: string, min: number }>, match?: "all" | "any", within?: number | null, maxLevel?: number | null, limit?: number, sort?: string, minSlots?: number | null, cleanOnly?: boolean, job?: string | null }} p */
export function huntOneStat(db, p) {
  const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 1;
  const rules = p.rules?.length ? p.rules : p.stat ? [{ stat: String(p.stat), op: ">=", min }] : [], first = rules[0]?.stat ?? "";   // the first rule names the column the app shows; no rule = every listing
  const r = huntStats(db, { category: p.category, rules, match: p.match === "any" ? "any" : "all", withinMin: p.within || null, lvMax: p.maxLevel ?? 0, job: p.job || "", minSlots: p.minSlots ?? null, clean: !!p.cleanOnly,
    sort: p.sort === "newest" ? "newest" : p.sort === "stat" ? "stat" : "price", limit: Math.min(Number(p.limit) || 50, 5000), cap: 5000 });
  const now = Date.now();
  const rows = r.rows.map((x) => {
    const stats = Object.fromEntries(Object.entries(x.stats).map(([k, v]) => [k, v.value])); if (x.slots != null) stats.slots = x.slots;
    return { item_id: x.item_id, game_id: x.game_id ?? null, name: x.name, level: x.level, icon_url: x.icon_url, usual: x.usual, price: x.price, qty: x.qty, stat: first, value: (first ? x.stats[first]?.value ?? (first === "slots" ? x.slots : first === "level" ? x.level : null) : null) ?? null, slots: x.slots,
      listed_at: x.listed_at, minutes_ago: x.listed_at ? Math.round((now - Date.parse(x.listed_at)) / 60000) : null, vs_fm: x.vs_fm, channel: x.channel, room: x.room, shop: x.shop, shop_title: x.shop_title, map_name: x.map_name,
      sig: `${x.price}|${x.listed_at}|${x.channel}|${x.room}`, scan_at: x.scan_at, scan_window: x.scan_window, stats };
  });
  return { category: p.category, stat: first, rules, match: p.match === "any" ? "any" : "all", min: rules[0]?.min ?? null, within: p.within ?? null, maxLevel: p.maxLevel ?? null, scanned_items: r.items_scanned, matches: r.matches, rows };
}
