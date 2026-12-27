// T118: game files answer name, type, level, class, stats and icon; meowdb is asked only for drop tables (never for Cash Shop items).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "./db.mjs";
import { ensureGameTables } from "./game-import.mjs";
import { buildNeed } from "./need.mjs";
import { cardsToRead, fieldSources, fromGameOnly } from "./game-facts.mjs";
import { applyCard } from "../routes-data-lib.mjs";

function fixture() {
  const db = openDb(":memory:");
  ensureGameTables(db);
  const game = db.prepare("INSERT INTO game_items (game_id, name, kind, cash, has_icon, json) VALUES (?, ?, ?, ?, 1, '{}')");
  game.run(1002000, "Plain Hat", "Eqp", 0); game.run(1002001, "Shop Hat", "Eqp", 1);
  const item = db.prepare("INSERT INTO items (id, name, category, game_id, meowdb_id, updated_at) VALUES (?, ?, 'Other', ?, ?, '2026-01-01')");
  item.run(1, "Plain Hat", 1002000, 11); item.run(2, "Shop Hat", 1002001, 12); item.run(3, "Old Test Thing", null, null);
  return db;
}

test("a card is needed only for an item that can drop", () => {
  const db = fixture();
  assert.deepEqual(buildNeed(db, "meowdb.com", { DATA: ".", ds: "cards" }).need.cards, [[11, 1, "Plain Hat"]]);
  assert.deepEqual(cardsToRead(db, [11, 12, 99]), [11, 99]);
  db.prepare("INSERT INTO cards (item_id, name, json, captured_at) VALUES (11, 'Plain Hat', '{}', '2026-01-01')").run();
  assert.deepEqual(cardsToRead(db, [11, 12]), []);
});

test("game items miss no game field; only items without a game record are listed, with the reason", () => {
  const by = Object.fromEntries(fieldSources(fixture()).map((f) => [f.key, f]));
  for (const k of ["name", "has_type", "has_level", "has_job", "stats", "icons", "has_game_id"]) { assert.equal(by[k].missing, 1, k); assert.deepEqual(by[k].examples, ["Old Test Thing"], k); assert.match(by[k].why, /game files/); }
  assert.equal(by.has_card.missing, 1);
  assert.match(by.has_card.source, /meowdb/);
});

test("a meowdb card does not set type, level or class of a game item", () => {
  const db = fixture();
  applyCard(db, { item_id: 11, name: "Plain Hat", category: "Equip", subtype: "Hat", requirements: { level: 99, job: "Thief" } });
  const r = db.prepare("SELECT level, job, site_sub FROM items WHERE id = 1").get();
  assert.deepEqual([r.level, r.job, r.site_sub], [null, null, null]);
});

test("meowdb copies of game stats are dropped for a game item, prices stay", () => {
  const rows = [{ stat: "req_level", source: "meowdb.com" }, { stat: "npc_price", source: "meowdb.com" }, { stat: "watk", source: "cozy.markets" }];
  assert.deepEqual(fromGameOnly(true, rows).map((r) => r.stat), ["npc_price", "watk"]);
  assert.equal(fromGameOnly(false, rows).length, 3);
});
