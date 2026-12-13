import { test } from "node:test";
import assert from "node:assert/strict";
import { safeIdent } from "./sql.mjs";

test("safeIdent quotes allowed names and refuses the rest", () => {
  assert.equal(safeIdent("items", ["items"]), '"items"');
  assert.throws(() => safeIdent("users", ["items"]));
  assert.throws(() => safeIdent('x"; DROP TABLE items; --', ['x"; DROP TABLE items; --']));
  assert.throws(() => safeIdent("1abc", new Set(["1abc"])));
});
