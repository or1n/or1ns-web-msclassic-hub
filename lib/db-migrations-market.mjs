// Tables that used to be made on first use now have a named migration. Additive only: IF NOT EXISTS, no row is read or changed.
export const MARKET_MIGRATIONS = [
  { name: "m30-market-side-tables", sql: `
    CREATE TABLE IF NOT EXISTS live_listings (
      item_id INTEGER NOT NULL, source TEXT NOT NULL, seller TEXT, channel INTEGER, room INTEGER, price INTEGER NOT NULL, qty INTEGER, map_name TEXT, seen TEXT, captured_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS live_listings_unique ON live_listings(item_id, source, IFNULL(seller, ''), IFNULL(channel, -1), IFNULL(room, -1), price);
    CREATE INDEX IF NOT EXISTS live_listings_item ON live_listings(item_id);
    CREATE TABLE IF NOT EXISTS megaphone (name_key TEXT PRIMARY KEY, name TEXT, sell_median INTEGER, sell_players INTEGER,
      buy_median INTEGER, buy_players INTEGER, shouted_by INTEGER, url TEXT, captured_at TEXT);
    CREATE TABLE IF NOT EXISTS megaphone_history (name_key TEXT NOT NULL, day TEXT NOT NULL, item_id INTEGER, sell_median INTEGER, sell_players INTEGER,
      buy_median INTEGER, buy_players INTEGER, shouted_by INTEGER, PRIMARY KEY (name_key, day));
    CREATE TABLE IF NOT EXISTS worn (
      game_id INTEGER NOT NULL, world TEXT NOT NULL, win TEXT NOT NULL, day TEXT NOT NULL,
      name TEXT, slot TEXT, rank INTEGER, wearers INTEGER, female_pct INTEGER, change INTEGER, captured_at TEXT NOT NULL,
      PRIMARY KEY (game_id, world, win, day));
    CREATE INDEX IF NOT EXISTS rate_limits_at ON rate_limits(at);
  ` },
];
