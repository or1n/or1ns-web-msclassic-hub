// The real Classic id comes from meowdb's icon (else kerning.gg by name); meso.watch rows filed by a wrong id move to the right item.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "./db.mjs";
import { fixGameIds, itemForSiteId } from "./game-ids.mjs";

test("game ids are corrected, meso.watch rows move once, every site id links", () => {
  const dir = mkdtempSync(join(tmpdir(), "gid-"));
  const db = openDb(join(dir, "t.db"));
  try {
    const now = "2026-12-13T00:00:00Z";
    const item = db.prepare("INSERT INTO items (id, name, category, game_id, meowdb_id, updated_at) VALUES (?, ?, 'Equip', ?, ?, ?)");
    item.run(710, "Red Skullcap", 1002002, 710, now);
    item.run(725, "Metal Koif", 1002002, 725, now);        // wrong: really 1002017
    item.run(900, "Kerning Only", 1099999, null, now);     // wrong, no card: kerning.gg names it
    const card = db.prepare("INSERT INTO cards (item_id, name, json, source_url, captured_at) VALUES (?, ?, ?, '', ?)");
    card.run(710, "Red Skullcap", JSON.stringify({ icon_url: "https://cdn.meowdb.com/icons/1002002.png" }), now);
    card.run(725, "Metal Koif", JSON.stringify({ icon_url: "https://cdn.meowdb.com/icons/1002017.png" }), now);
    db.prepare("INSERT INTO external_ids (source, ext_id, name, captured_at) VALUES ('kerning.gg', '1040000', 'Kerning Only', ?)").run(now);
    // a meso.watch sale for game id 1002002 was filed under Metal Koif (the wrong item)
    db.prepare("INSERT INTO sales (item_id, sold_at, price, qty, captured_at, sig) VALUES (725, ?, 100, 1, ?, 'mw:1')").run(now, now);
    const c = fixGameIds(db, { now });
    const g = (id) => db.prepare("SELECT game_id FROM items WHERE id = ?").get(id).game_id;
    assert.equal(g(710), 1002002);
    assert.equal(g(725), 1002017);
    assert.equal(g(900), 1040000);
    assert.equal(db.prepare("SELECT item_id FROM sales WHERE sig = 'mw:1'").get().item_id, 710);
    assert.equal(c.moved, 1);
    assert.equal(itemForSiteId(db, "meso.watch", 1002017), 725);
    assert.equal(itemForSiteId(db, "meowdb.com", 710), 710);
    assert.equal(itemForSiteId(db, "kerning.gg", "1040000"), 900);
    assert.deepEqual(fixGameIds(db, { now }).moved, 0);   // a second run changes nothing
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a crate card with another item's picture does not take that item's game id", () => {
  const dir = mkdtempSync(join(tmpdir(), "gid-"));
  const db = openDb(join(dir, "t.db"));
  try {
    const now = "2026-12-26T00:00:00Z";
    db.exec("CREATE TABLE game_items (game_id INTEGER PRIMARY KEY, name TEXT)");
    const game = db.prepare("INSERT INTO game_items (game_id, name) VALUES (?, ?)");
    game.run(1060000, "Blue-Striped Boxers");
    game.run(5222004, "Holiday Mystery Fashion Crate");
    db.prepare("INSERT INTO items (id, name, category, game_id, meowdb_id, updated_at) VALUES (1156, 'Holiday Mystery Fashion Crate', 'Cash', 1060000, 1156, ?)").run(now);
    db.prepare("INSERT INTO cards (item_id, name, json, source_url, captured_at) VALUES (1156, 'Holiday Mystery Fashion Crate', ?, '', ?)").run(JSON.stringify({ icon_url: "https://cdn.meowdb.com/icons/1060000.png" }), now);
    fixGameIds(db, { now });
    assert.equal(db.prepare("SELECT game_id FROM items WHERE id = 1156").get().game_id, 5222004);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
