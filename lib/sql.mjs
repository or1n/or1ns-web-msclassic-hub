// Safe SQL identifiers (A4). Table and column names cannot be bound as parameters, so any name built into SQL
// must be on an allow-list and look like a plain identifier; it is then double-quoted.
const PLAIN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Returns `"name"` when name is in allowList (an array or Set) and is a plain identifier; throws otherwise. */
export function safeIdent(name, allowList) {
  const ok = allowList instanceof Set ? allowList.has(name) : allowList.includes(name);
  if (!ok || !PLAIN.test(name)) throw new Error(`unsafe SQL identifier: ${JSON.stringify(name)}`);
  return `"${name}"`;
}

/** Names of the tables in this database: the allow-list for table identifiers. */
export const tableNames = (db) => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
