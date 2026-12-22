// READY BUT NOT RUN. Indexes for the wiki read routes (crafting, ingredients, buffs, showcase): case-insensitive item-name lookups and nameless game items.
// Additive only (IF NOT EXISTS), no row changes. The owner applies it: append it to ALL_MIGRATIONS in lib/db-migrations.mjs (backup: true) and restart the hub,
// or run once against a copy: node -e "import('./lib/migrations-pending/m42-lookup-indexes.mjs').then(m=>console.log(m.SQL))"
export const NAME = "m42-lookup-indexes";
export const SQL = `
  CREATE INDEX IF NOT EXISTS items_name_lower ON items(LOWER(name));
  CREATE INDEX IF NOT EXISTS game_items_name ON game_items(name);
  CREATE INDEX IF NOT EXISTS cards_item ON cards(item_id);
`;
