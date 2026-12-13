// B3: queries name their fields; undeclared fields never reach a view, and every declared field exists in the schema.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { FIELDS, cols, projectDto } from "./fields.mjs";
import { openDb } from "./db.mjs";

test("projectDto drops undeclared fields", () => {
  const row = { id: 1, item_id: 2, raw_file: "C:/secret/path.json", filter_json: "{}", listing_count: 3 };
  const dto = projectDto("scansView", row);
  assert.equal(dto.raw_file, undefined);
  assert.equal(dto.filter_json, undefined);
  assert.equal(dto.listing_count, 3);
});

test("cols refuses unknown views", () => {
  assert.throws(() => cols("users"));
  assert.match(cols("items", "i"), /^i\."id", i\."name"/);
});

test("every declared field exists in a fresh database", () => {
  const dir = mkdtempSync(join(tmpdir(), "fields-"));
  try {
    const db = openDb(join(dir, "msclassic.db"));
    for (const [view, table] of [["items", "items"], ["scansView", "scans"], ["sources", "sources"], ["market_snapshots", "market_snapshots"], ["meso_prices", "meso_prices"], ["jobs", "jobs"]]) {
      const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
      for (const f of FIELDS[view]) assert.ok(have.has(f), `${table}.${f} is declared but not in the schema`);
    }
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("pickCols keeps only asked, declared fields and always the id", async () => {
  const { pickCols } = await import("./fields.mjs");
  assert.equal(pickCols("items", "name,icon_url"), '"id", "name", "icon_url"');
  assert.equal(pickCols("items", "name,secret_path"), '"id", "name"');
  assert.equal(pickCols("items", ""), pickCols("items", "nope"));
});
