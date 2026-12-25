import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../lib/db.mjs";
import { parseFashion, saveFashionPage, wornByGameId } from "../lib/classicrank.mjs";

// Fixture: rows copied in shape from classicrank.com/fashion on 2026-12-22 (the top-15 block wraps the icon in a span, the full list does not;
// the full list comes last and wins). Names and counts are shortened.
const top = `<li><span class="fpos">2</span><span class="gicon"><img src="/items/mcw/1087020.png" alt="" width="32" height="32" loading="lazy"></span><span class="fname"><b>Blue Watch</b><small class="muted">Gloves<span class="flean fl-u" title="If as many women as men played, 44% of the people wearing it would be women.">⚥ Unisex</span></small></span><span class="fbar" aria-hidden="true"><i style="width:61.6%"></i></span><span class="fn" title="22,137 characters">22,137</span></li>`;
const full = [
  `<li><span class="fpos">2</span><img src="/items/mcw/1087020.png" alt="" width="32" height="32" loading="lazy"><span class="fname"><b>Blue Watch</b><small class="muted">Gloves<span class="flean fl-u" title="If as many women as men played, 44% of the people wearing it would be women.">⚥ Unisex</span></small></span><span class="fchg fc-up">▲ 3</span><span class="fn">22,137</span></li>`,
  `<li><span class="fpos">183</span><img src="/items/mcw/1007324.png" alt="" width="32" height="32" loading="lazy"><span class="fname"><b>Slime Hair Pin</b><small class="muted">Hat<span class="flean fl-f fl-soft" title="If as many women as men played, 61% of the people wearing it would be women.">♀ Leans women</span></small></span><span class="fchg fc-same">–</span><span class="fn">2,590</span></li>`,
].join("");
const html = `<ul>${top}</ul><ul>${full}</ul>`;

test("the full list is read, the icon-wrapped top block is not double counted", () => {
  const rows = parseFashion(html);
  assert.equal(rows.length, 2);
  const w = rows.find((r) => r.game_id === 1087020);
  assert.deepEqual([w.name, w.slot, w.wearers, w.rank, w.change, w.female_pct], ["Blue Watch", "Gloves", 22137, 2, 3, 44]);
  const p = rows.find((r) => r.game_id === 1007324);
  assert.deepEqual([p.wearers, p.change, p.female_pct], [2590, 0, 61]);
});

test("a fashion page from the extension is filed per world and window, one row per item and day", () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), "cr-")), "t.db"));
  const a = saveFashionPage(db, { url: "https://classicrank.com/fashion?w=7d&world=windia", html });
  assert.deepEqual([a.saved, a.win, a.world], [2, "7d", "windia"]);
  saveFashionPage(db, { url: "https://classicrank.com/fashion?w=7d&world=windia", html });   // the same day again replaces, never doubles
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM worn").get().n, 2);
  assert.equal(wornByGameId(db, "windia").get(1087020).d7, 22137);
  assert.equal(saveFashionPage(db, { url: "https://classicrank.com/fashion?w=9y", html }).saved, 0, "an unknown window is refused");
  assert.equal(saveFashionPage(db, { url: "https://classicrank.com/fashion", html: "<p>nothing</p>" }).saved, 0);
});

test("a row the site wrapped in extra elements is still read", () => {
  const rows = parseFashion('<ul><li class="x"><span class="fpos">4</span><span class="gicon"><img src="/items/mcw/1002357.png" alt=""></span><span class="fname"><b>Angel Halo</b><small class="muted">Hat</small></span><span class="fbar"><i></i></span><span class="fn" title="12,633 characters">12,633</span></li></ul>');
  assert.deepEqual([rows[0].game_id, rows[0].rank, rows[0].slot, rows[0].wearers], [1002357, 4, "Hat", 12633]);
});
