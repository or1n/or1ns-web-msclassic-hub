// C12: every write-route validator accepts what the pages send and refuses a wrong type for a field the handler reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { check } from "../../../../shared/node/schema.mjs";
import { BODY } from "./body-shapes.mjs";

/** @type {Record<string, { good: any[], bad: any[] }>} */
const CASES = {
  "/api/shutdown": { good: [{}], bad: [[]] },
  "/api/fix-categories": { good: [{}], bad: [[]] },
  "/api/game/extract": { good: [{}], bad: [[]] },
  "/api/game/refused/clear": { good: [{}], bad: [[]] },
  "/api/ledger/snapshot": { good: [{}], bad: [[]] },
  "/api/jobs/stop": { good: [{}], bad: [[]] },
  "/api/jobs/retry": { good: [{}], bad: [[]] },
  "/api/mwatch/press": { good: [{}], bad: [[]] },
  "/api/jobs": { good: [{ kind: "market", params: { a: 1 } }], bad: [{}, { kind: 5 }] },
  "/api/jobs/report": { good: [{ status: "running", done: 3, total: 9, result: { a: 1 } }], bad: [{ done: "many" }, { status: 5 }] },
  "/api/icons/meowdb-miss": { good: [{ ids: [1, 2] }], bad: [{}, { ids: "1" }] },
  "/api/item-detail": { good: [{ id: 5, name: "Hat" }], bad: [{}, { id: "abc" }] },
  "/api/item-places": { good: [{ rows: [{ id: 1, cat: "Armor" }] }], bad: [{}, { rows: [1] }] },
  "/api/item-stats": { good: [{ items: [{ name: "a", stats: {} }] }], bad: [{ items: {} }, { items: ["x"] }] },
  "/api/items/relink": { good: [{ from: 1, to: 2 }], bad: [{ from: 1 }, { from: 0, to: 2 }] },
  "/api/market-snapshot": { good: [{ item_id: 4, stats: { low: 1 } }], bad: [{ item_id: 4 }, { item_id: 4, stats: 5 }] },
  "/api/sales": { good: [{ item_id: 4, rows: [{ sold_at: "x", price: 1 }] }], bad: [{ item_id: 4 }, { item_id: 4, rows: [1] }] },
  "/api/meso-prices": { good: [{ per_1k: 3.2, currency: "EUR" }], bad: [{ per_1k: 3 }, { per_1k: 3, currency: "eur" }] },
  "/api/meowdb/api-capture": { good: [{ json: { itemId: 1 }, name: "x" }], bad: [{ name: 4 }] },
  "/api/meowdb/card": { good: [{ html: "<div></div>" }], bad: [{}, { html: 5 }] },
  "/api/mesowatch/item": { good: [{ id: "a:12", rows: [] }, { id: 12 }], bad: [{ id: {} }, { rows: 3 }] },
  "/api/mesowatch/recent": { good: [{ rows: [{ id: "basil:1" }] }], bad: [{}, { rows: [] }] },
  "/api/nx-teach": { good: [{ name: "buff", frames: [1] }], bad: [{}, { name: "" }] },
  "/api/overlay/alert": { good: [{ text: "gone" }, { clear: true }], bad: [{ text: 5 }] },
  "/api/overlay/live": { good: [{ on: true, design: {} }], bad: [{ on: "maybe" }] },
  "/api/mwatch/play": { good: [{ notes: [[880, 0, 0.1]] }, { say: "Recast Haste", pitch: 1, rate: 1, voice: "" }], bad: [{ say: 5 }, { notes: "beep" }] },
  "/api/mwatch/arm": { good: [{ key: "F5", armed: true }], bad: [{ armed: "maybe" }] },
  "/api/mwatch/command": { good: [{ cmd: "record", i: 2 }], bad: [{}, { cmd: "stop", i: 1.5 }] },
  "/api/mwatch/sendkey": { good: [{ key: "F5", rule: "hp" }], bad: [{}, { key: "" }] },
  "/api/mwatch/frame": { good: [{ session: "s1", file: "a.png", png: "AAAA" }], bad: [{ session: "s1" }, { session: "s", file: "a", png: 4 }] },
  "/api/mwatch/note": { good: [{ session: "s1", data: { a: 1 } }], bad: [{ data: {} }, { session: "s1" }] },
  "/api/mwatch/open": { good: [{}, { session: "s1" }], bad: [{ session: 4 }] },
  "/api/mwatch/window": { good: [{ found: false }, { found: true, hwnd: 5, title: "MapleStory", exe: "MapleStory.exe", w: 1366, h: 768 }], bad: [{ found: "perhaps" }, { hwnd: "x" }] },
  "/api/mwatch/state": { good: [{ sharing: true, tab: "t" }, { hp: 5 }], bad: [{ sharing: "perhaps" }] },
};

test("every body validator has a case", () => assert.deepEqual(Object.keys(BODY).sort(), Object.keys(CASES).sort()));
for (const [path, { good, bad }] of Object.entries(CASES)) {
  test(`validator ${path}`, () => {
    for (const g of good) assert.equal(check(BODY[path], g).ok, true, JSON.stringify(g));
    for (const b of bad) assert.equal(check(BODY[path], b).ok, false, JSON.stringify(b));
  });
}
