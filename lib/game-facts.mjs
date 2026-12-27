// Which source answers which item field (roadmap T118). Names, type, level, class, stats, requirements and icons come from the game files
// (game_items, data/icons/game). meowdb is asked only for what the files do not hold: drop tables and chances, long price history (and NPC shop stock).
// Everything here is SQL text built from constants, for a query on `items i`.

import { andWhere } from "./sql-ident.mjs";

/** The item has a record in the game files. */
export const IN_GAME = "EXISTS (SELECT 1 FROM game_items g WHERE g.game_id = i.game_id)";
/** A Cash Shop item: no monster drops it. */
export const CASH_ITEM = "EXISTS (SELECT 1 FROM game_items g WHERE g.game_id = i.game_id AND (g.cash = 1 OR g.kind IN ('Cash', 'Pet')))";
export const HAS_CARD = "EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id)";
/** A meowdb card is read only for its drop table: not held yet, and the item can drop. */
export const NEEDS_CARD = `i.meowdb_id IS NOT NULL AND NOT ${HAS_CARD} AND NOT ${CASH_ITEM}`;

/** SQL "the hub can answer this field" per coverage field. */
export const HAS = {
  icons: "(COALESCE(i.icon_url, '') <> '' OR EXISTS (SELECT 1 FROM game_items g WHERE g.game_id = i.game_id AND g.has_icon = 1))",
  has_type: `(COALESCE(i.site_sub, '') NOT IN ('', 'Other') OR ${andWhere([IN_GAME])})`,
  has_level: `(i.level IS NOT NULL OR ${andWhere([IN_GAME])})`,
  has_job: `(COALESCE(i.job, '') <> '' OR ${andWhere([IN_GAME])})`,
  has_game_id: "i.game_id IS NOT NULL",
  has_card: `NOT (${NEEDS_CARD})`,
};

const GAME = "game files";
/** One row per field for the Scanning page: where it comes from, how many items lack it and why. */
export const FIELD_SOURCES = [
  { key: "name", label: "Name", source: GAME, has: IN_GAME },
  { key: "has_type", label: "Type", source: GAME, has: HAS.has_type },
  { key: "has_level", label: "Level and requirements", source: GAME, has: HAS.has_level },
  { key: "has_job", label: "Class", source: GAME, has: HAS.has_job },
  { key: "stats", label: "Stats", source: GAME, has: IN_GAME },
  { key: "icons", label: "Icon", source: "game files, else a saved site picture", has: HAS.icons },
  { key: "has_game_id", label: "Game id", source: GAME, has: HAS.has_game_id },
  { key: "has_card", label: "Drop table and chances", source: "meowdb card (the game files hold no drop table)", has: HAS.has_card },
  { key: "history", label: "Long price history", source: "meowdb", has: "EXISTS (SELECT 1 FROM daily_prices d WHERE d.item_id = i.id AND d.source = 'meowdb')" },
];
const WHY = {
  has_card: "The drop card was not read yet. Cash Shop items are not counted: nothing drops them.",
  history: "meowdb has not been read for these yet, or has no price history for them.",
};
const NO_RECORD = "No record in the game files (test items and items removed from the client).";

/** @param {any} db @returns {{ key: string, label: string, source: string, missing: number, why: string, examples: string[] }[]} */
export function fieldSources(db) {
  return FIELD_SOURCES.map(({ key, label, source, has }) => {
    const missing = db.prepare(`SELECT COUNT(*) AS n FROM items i WHERE NOT ${andWhere([has])}`).get().n;
    const examples = missing ? db.prepare(`SELECT i.name AS name FROM items i WHERE NOT ${andWhere([has])} ORDER BY i.id LIMIT 8`).all().map((r) => r.name) : [];
    return { key, label, source, missing, why: missing ? WHY[key] ?? NO_RECORD : "", examples: key === "history" ? [] : examples };
  });
}

/** meowdb ids of a list that still need a card (a drop table); ids the hub does not know are kept. @param {any} db @param {unknown[]} mids */
export function cardsToRead(db, mids) {
  const skip = db.prepare(`SELECT 1 AS x FROM items i WHERE i.meowdb_id = ? AND NOT ${andWhere([NEEDS_CARD])} LIMIT 1`);
  return mids.map(Number).filter((m) => m > 0 && !skip.get(m));
}

/** Item stats from meowdb that repeat what the game files say are not shown for an item the files hold (prices stay). */
export const fromGameOnly = (linked, rows) => (linked ? rows.filter((s) => s.source !== "meowdb.com" || /price|sell/.test(s.stat)) : rows);
