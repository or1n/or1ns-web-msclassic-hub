// A readable picture of a database's structure (tables, columns, indexes), used by the schema snapshot test (G10):
// a fresh database must match lib/schema.snapshot.txt, so a change to the migrations that is not intended fails a test.
/** @param {any} db @returns {string} */
import { tableInfo, indexInfo } from "./sql-ident.mjs";
export function schemaSnapshot(db) {
  const out = [];
  const objects = db.prepare("SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
  for (const o of objects) {
    if (o.type === "table") {
      const cols = tableInfo(db, o.name)
        .map((c) => `${c.name} ${c.type}${c.notnull ? " NOT NULL" : ""}${c.pk ? ` PK${c.pk}` : ""}`);
      out.push(`table ${o.name}(${cols.join(", ")})`);
    } else if (o.type === "index") {
      const cols = indexInfo(db, o.name).map((c) => c.name ?? "expr");
      out.push(`index ${o.name} on ${o.tbl_name}(${cols.join(", ")})`);
    }
  }
  return out.join("\n") + "\n";
}
