// Vetted ways to put a NAME or a fixed fragment into SQL text. Values are always bound `?` parameters; only names and code-owned
// fragments are ever built into SQL, and only through these helpers (the check counts every other interpolation in SQL).
//   ident(name, allow)  a quoted identifier that is on an allow-list (array or Set) and plain
//   tbl(db, name)       a quoted table that exists in this database
//   idents(names, allow) comma list of quoted identifiers
//   tableInfo / indexInfo  the PRAGMA lists through the bound table functions (no interpolation at all)
//   andWhere(parts) / whereSql(parts)  join code-owned condition fragments; each must be identifiers, operators, `?` and simple literals
import { safeIdent } from "./sql.mjs";

export const ident = (name, allow) => safeIdent(name, allow);
export const idents = (names, allow) => names.map((n) => safeIdent(n, allow)).join(", ");

/** `"table"` when it is a plain name that exists as a table in db; throws otherwise. */
export function tbl(db, name) {
  if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`unsafe SQL table: ${JSON.stringify(name)}`);
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)) throw new Error(`unknown SQL table: ${name}`);
  return `"${name}"`;
}

/** Columns of a table: [{ cid, name, type, notnull, dflt_value, pk }] (bound table function, nothing interpolated). */
export const tableInfo = (db, table) => db.prepare('SELECT cid, name, type, "notnull", dflt_value, pk FROM pragma_table_info(?)').all(String(table));
/** Columns of an index: [{ seqno, cid, name }]. */
export const indexInfo = (db, index) => db.prepare("SELECT seqno, cid, name FROM pragma_index_info(?)").all(String(index));

const SIMPLE_LITERAL = /'[\w .:%!|/\-]*'/g;
const CAST_NAME = /CAST\("[A-Za-z_]\w*" AS TEXT\)/g;   // the one place a name quoted by ident() appears
const SHAPE = /^[\w.\s()=<>!?,%*+|\-]*$/;
/** A condition fragment is safe when, after removing simple '...' literals, only identifiers, operators, brackets and `?` remain. */
export function checkFragment(f) {
  const s = String(f);
  if (!SHAPE.test(s.replace(SIMPLE_LITERAL, "''").replace(/''/g, "").replace(CAST_NAME, "x")) || /--|\/\*/.test(s)) throw new Error(`unsafe SQL fragment: ${JSON.stringify(s.slice(0, 80))}`);
  return s;
}
/** `a AND b AND c` from code-owned condition fragments ("1 = 1" when there are none). */
export const andWhere = (parts) => (parts.length ? parts.map((p) => `(${checkFragment(p)})`).join(" AND ") : "1 = 1");
/** `WHERE a AND b`, or "" when there are no conditions. */
export const whereSql = (parts) => (parts.length ? `WHERE ${andWhere(parts)}` : "");
/** A fixed fragment (ORDER BY text, a CASE expression) that must be one of the listed strings; returns it unchanged. */
export function oneOf(value, allowed) { if (!allowed.includes(value)) throw new Error(`unsafe SQL fragment: ${JSON.stringify(String(value).slice(0, 80))}`); return value; }
