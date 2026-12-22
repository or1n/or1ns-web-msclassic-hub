import { test } from "node:test";
import assert from "node:assert/strict";
import { Database } from "node:sqlite";
import { ident, idents, tbl, tableInfo, indexInfo, andWhere, whereSql, checkFragment, oneOf } from "./sql-ident.mjs";

test("identifiers are whitelisted and quoted", () => {
  assert.equal(ident("name", ["id", "name"]), '"name"');
  assert.equal(idents(["id", "name"], new Set(["id", "name"])), '"id", "name"');
  assert.throws(() => ident("name; DROP TABLE items", ["name; DROP TABLE items"]), /unsafe/);
  assert.throws(() => ident("evil", ["id"]), /unsafe/);
});
test("tbl needs a real, plain table name; PRAGMA lists use bound table functions", () => {
  const db = new Database(":memory:"); db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL); CREATE INDEX t_name ON t(name);");
  assert.equal(tbl(db, "t"), '"t"');
  assert.throws(() => tbl(db, "missing"), /unknown/);
  assert.throws(() => tbl(db, 't"; DROP TABLE t; --'), /unsafe/);
  assert.deepEqual(tableInfo(db, "t").map((c) => c.name), ["id", "name"]);
  assert.deepEqual(indexInfo(db, "t_name").map((c) => c.name), ["name"]);
  assert.deepEqual(tableInfo(db, 'x"; DROP TABLE t'), []);
});
test("where fragments: identifiers, operators, ? and simple literals only", () => {
  assert.equal(andWhere(["i.id = ?", "i.kind = 'weapon'"]), "(i.id = ?) AND (i.kind = 'weapon')");
  assert.equal(andWhere([]), "1 = 1");
  assert.equal(whereSql([]), "");
  assert.equal(whereSql(["a = ?"]), "WHERE (a = ?)");
  assert.equal(checkFragment("COALESCE(NULLIF(i.site_sub, ''), 'Other') = ?"), "COALESCE(NULLIF(i.site_sub, ''), 'Other') = ?");
  for (const bad of ["1; DROP TABLE x", "a = 1 -- x", "a = 'x' OR 'a'='a\\'", "a = \"b\"", "a /* x */", "a = 'it''s; drop'"]) assert.throws(() => checkFragment(bad), /unsafe/, bad);
});
test("oneOf only passes listed fragments", () => {
  assert.equal(oneOf("price ASC", ["price ASC", "price DESC"]), "price ASC");
  assert.throws(() => oneOf("price; --", ["price ASC"]), /unsafe/);
});
