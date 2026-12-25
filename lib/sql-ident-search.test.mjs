import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFragment, ident } from "./sql-ident.mjs";

test("the game data search passes: ident() quotes the column name", () => {
  const f = `name LIKE ? OR CAST(${ident("id", ["id"])} AS TEXT) = ?`;
  assert.equal(checkFragment(f), f);
});

test("quoting does not open a way around the check", () => {
  for (const bad of ['name = "a; DROP TABLE x"', 'x = 1; DELETE FROM y', '"a" -- c', 'a = "b c"']) assert.throws(() => checkFragment(bad), /unsafe SQL fragment/);
});
