// Stat range rule check. Rule (tools/wz/game-rules.mjs statRange): d = floor(base / 10) + 1, a new equip rolls each stat in
// [base - d, base + d], never below 0. The client only holds the base, so the rule is tested against what sites recorded:
//   1. clean copies seen for sale or sold (listings and sales whose slots left = the game's slot count: nothing was applied),
//      every stat must lie inside the rule's range: the real test of the rule;
//   2. cozy.markets range_<stat>_min / _max (item_stats): the site's own range per item, compared with the rule's range;
//   3. meowdb base stats (item_stats w_atk, wdef ...): must equal the client's base.
import { statRange } from "../tools/wz/game-rules.mjs";
import { ident } from "./sql-ident.mjs";
import { GAME_STAT } from "./game-dto.mjs";
import { stdStat } from "./game-link.mjs";

/** Where a value falls against the rule for base: "in", "below" or "above". */
export function placeValue(base, value) {
  const r = statRange(base);
  return value < r.min ? "below" : value > r.max ? "above" : "in";
}

/** How a site's [min, max] compares with the rule's: "same", "inside", "wider", "min_low", "max_high", "shifted". */
export function compareRange(base, min, max) {
  const r = statRange(base);
  if (min === r.min && max === r.max) return "same";
  if (min >= r.min && max <= r.max) return "inside";
  if (min < r.min && max > r.max) return "wider";
  if (min < r.min) return "min_low";
  if (max > r.max) return "max_high";
  return "shifted";
}

const baseStats = (json) => { const o = {}; for (const [k, v] of Object.entries(JSON.parse(json || "{}"))) if (GAME_STAT[k] && Number.isFinite(v)) o[GAME_STAT[k]] = (o[GAME_STAT[k]] || 0) + v; return o; };

/** The whole report: match rates and every mismatch pattern with examples. */
export function rangeCheck(db, { examples = 8 } = {}) {
  const game = new Map();
  for (const r of db.prepare("SELECT g.game_id, g.name, g.slots, g.stats_json, i.id AS hub_id FROM game_items g JOIN items i ON i.game_id = g.game_id WHERE g.kind = 'Eqp' AND g.cash = 0").all()) game.set(r.hub_id, { ...r, base: baseStats(r.stats_json) });
  const out = { rule: "d = floor(base / 10) + 1; roll in [base - d, base + d]; never below 0", clean_copies: null, site_ranges: null, base_values: null };

  // 1. clean copies
  const cc = { values: 0, in: 0, below: 0, above: 0, items: new Set(), patterns: {}, examples: [], at_edge: 0, edge_needs_plus_one: 0 };
  const off = (it, stat, value, where) => {
    const r = statRange(it.base[stat]);
    const key = `${where}: ${value < r.min ? r.min - value : value - r.max} past the rule (base ${it.base[stat] < 10 ? "<10" : it.base[stat] < 50 ? "10-49" : "50+"})`;
    cc.patterns[key] = (cc.patterns[key] || 0) + 1;
    if (cc.examples.length < examples * 3) cc.examples.push({ item: it.name, game_id: it.game_id, stat, base: it.base[stat], value, rule: [r.min, r.max] });
  };
  for (const t of ["listings", "sales"]) {
    for (const row of db.prepare(`SELECT item_id, stats_json FROM ${ident(t, ["listings", "sales"])} WHERE stats_json IS NOT NULL AND stats_json <> '{}'`).all()) {
      const it = game.get(row.item_id); if (!it || !it.slots) continue;
      let s; try { s = JSON.parse(row.stats_json); } catch { continue; }
      if (Number(s.slots) !== it.slots) continue;   // not clean: a scroll was used (or failed)
      for (const [k, v] of Object.entries(s)) {
        const stat = stdStat(k); if (stat === "slots" || !Number.isFinite(v) || it.base[stat] == null) continue;
        cc.values++; cc.items.add(it.game_id);
        const p = placeValue(it.base[stat], v); cc[p]++;
        // the rule's edge (base +- d) is seen; "needs +1": also outside a plain 10% rule (d = ceil(base / 10)), so the +1 is real
        const b = it.base[stat], d = Math.floor(b / 10) + 1;
        if (p === "in" && Math.abs(v - b) === d && v >= 0) { cc.at_edge++; if (d > Math.ceil(b / 10)) cc.edge_needs_plus_one++; }
        if (p !== "in") off(it, stat, v, p);
      }
    }
  }
  out.clean_copies = { at_rule_edge: cc.at_edge, at_edge_outside_plain_10pct: cc.edge_needs_plus_one, values: cc.values, items: cc.items.size, in_range: cc.in, below: cc.below, above: cc.above, match_rate: cc.values ? Math.round((1e4 * cc.in) / cc.values) / 100 : null, patterns: cc.patterns, examples: cc.examples };

  // 2. cozy.markets ranges
  const sr = { compared: 0, by: {}, examples: {} };
  const ranges = new Map();
  for (const r of db.prepare("SELECT item_id, std_stat, value FROM item_stats WHERE item_id IS NOT NULL AND std_stat LIKE 'range_%' AND value IS NOT NULL").all()) {
    const m = /^range_(.+)_(min|max)$/.exec(r.std_stat); if (!m || m[1] === "slots") continue;
    const k = r.item_id + "|" + m[1]; const o = ranges.get(k) || {}; o[m[2]] = r.value; ranges.set(k, o);
  }
  for (const [k, v] of ranges) {
    const [id, stat] = k.split("|"); const it = game.get(Number(id));
    if (!it || it.base[stat] == null || v.min == null || v.max == null) continue;
    const c = compareRange(it.base[stat], v.min, v.max); sr.compared++; sr.by[c] = (sr.by[c] || 0) + 1;
    if (c !== "same" && (sr.examples[c] ||= []).length < examples) { const r = statRange(it.base[stat]); sr.examples[c].push({ item: it.name, game_id: it.game_id, stat, base: it.base[stat], site: [v.min, v.max], rule: [r.min, r.max] }); }
  }
  out.site_ranges = { source: "cozy.markets range_<stat>_min/max", compared: sr.compared, by: sr.by, match_rate: sr.compared ? Math.round((1e4 * (sr.by.same || 0)) / sr.compared) / 100 : null, examples: sr.examples };

  // 3. meowdb base values
  const bv = { compared: 0, equal: 0, differ: [] };
  const STATS = new Set(Object.values(GAME_STAT));
  for (const r of db.prepare("SELECT item_id, std_stat, value FROM item_stats WHERE item_id IS NOT NULL AND source = 'meowdb.com' AND value IS NOT NULL").all()) {
    if (!STATS.has(r.std_stat)) continue;
    const it = game.get(r.item_id); if (!it || it.base[r.std_stat] == null) continue;
    bv.compared++;
    if (it.base[r.std_stat] === r.value) bv.equal++; else if (bv.differ.length < 40) bv.differ.push({ item: it.name, game_id: it.game_id, stat: r.std_stat, client: it.base[r.std_stat], meowdb: r.value });
  }
  out.base_values = { source: "meowdb.com base stats", compared: bv.compared, equal: bv.equal, match_rate: bv.compared ? Math.round((1e4 * bv.equal) / bv.compared) / 100 : null, differ: bv.differ };
  return out;
}
