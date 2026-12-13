// Declared fields per table (B3). Queries name their columns from here instead of "select star", so a column added later
// (a note, a token, a server path) never reaches the browser unless it is added to a view on purpose.
export const FIELDS = {
  items: ["id", "name", "category", "subtype", "crate", "usual", "favorite", "source", "last_scanned", "lowest", "listings", "updated_at",
    "site_category", "site_sub", "icon_url", "icon_source", "level", "game_id", "meowdb_id", "job"],
  // raw_file (a server path) and filter_json stay on the server
  scansView: ["id", "item_id", "window_label", "window_seconds", "captured_at", "source", "listing_count"],
  sources: ["id", "name", "url", "robots", "terms", "access", "notes", "checked_at"],
  market_snapshots: ["id", "item_id", "captured_at", "source", "listed", "low", "p25", "median", "high", "last_price", "sold", "sold_median",
    "last_sold", "day_listed", "day_listed_avg", "day_sold", "day_sold_avg", "day_volume"],
  meso_prices: ["id", "source", "server", "currency", "per_1k", "sort", "url", "captured_at"],
  megaphone: ["name_key", "name", "sell_median", "sell_players", "buy_median", "buy_players", "shouted_by", "url", "captured_at"],
  jobs: ["id", "kind", "params_json", "status", "progress", "created_by", "return_url", "created_at", "started_at", "finished_at", "result_json"],
  worn: ["game_id", "world", "win", "day", "name", "slot", "rank", "wearers", "female_pct", "change", "captured_at"],
};

const PLAIN = /^[a-z_][a-z0-9_]*$/;
/** "a.id, a.name, ..." for a declared field list, with an optional table alias. */
export function cols(view, alias = "") {
  const list = FIELDS[view];
  if (!list) throw new Error(`no declared fields for ${view}`);
  const p = alias ? `${alias}.` : "";
  return list.map((c) => { if (!PLAIN.test(c)) throw new Error(`bad field ${c}`); return `${p}"${c}"`; }).join(", ");
}

/** Like cols(), but only the fields a page asked for (`?fields=id,name,icon_url`) that the view declares; none asked = all. */
export function pickCols(view, wanted, alias = "") {
  const asked = String(wanted || "").split(",").map((s) => s.trim()).filter((c) => FIELDS[view]?.includes(c));
  if (!asked.length) return cols(view, alias);
  if (!asked.includes("id") && FIELDS[view].includes("id")) asked.unshift("id");   // rows stay keyed by their item id
  const p = alias ? `${alias}.` : "";
  return asked.map((c) => `${p}"${c}"`).join(", ");
}

/** Keeps only the declared fields of a row (for rows built elsewhere). */
export function projectDto(view, row) {
  if (!row) return row;
  const out = {};
  for (const c of FIELDS[view]) if (c in row) out[c] = row[c];
  return out;
}
