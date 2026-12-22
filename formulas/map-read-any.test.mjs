import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decodePng } from "../lib/png-lite.mjs";
import { prepareMapData } from "./map-read.mjs";
import { readAnyMap } from "./map-read-any.mjs";
import { splitWords, prepareClosedIndex } from "./map-title-closed.mjs";

// Owner's own recorded crops (private, git-ignored): data/fixtures/map-title/png/*.png (converted from the jpegs, labels.json beside them).
// Crops are the top-left 360x50 / 420x220 of the frame upscaled 1.3 to 1.6 times, so scale differs from live frames: the readers are scale-free.
const DIR = new URL("../data/fixtures/map-title/", import.meta.url), have = existsSync(new URL("labels.json", DIR)) && existsSync(new URL("png/closed-01.png", DIR));

test("colon word is found by geometry: a lone narrow mark starting below the cap line", () => {
  const g = (x0, x1, y0, y1) => ({ x0, x1, y0, y1 });
  const glyphs = [g(0, 5, 0, 9), g(7, 12, 3, 9), g(14, 18, 0, 9), g(30, 31, 3, 9), g(40, 45, 0, 9), g(47, 52, 3, 9)];   // "Vir : He"
  const r = splitWords(glyphs); assert.equal(r.words.length, 3); assert.equal(r.colon, 1);
  assert.equal(splitWords([g(0, 5, 0, 9), g(7, 8, 0, 9), g(9, 12, 3, 9)]).colon, -1);   // an "i" (dot at cap line) is not a colon
});

test("closed index groups the maps by street", () => {
  const ix = prepareClosedIndex([{ id: 1, name: "A", street: "S" }, { id: 2, name: "B", street: "S" }, { id: 3, name: "C", street: "T" }]);
  assert.equal(ix.streets.length, 2); assert.equal(ix.by.get("S").length, 2);
});

test("owner fixtures: layout is detected and the map is read, per state", { skip: !have && "private fixtures not present" }, () => {
  const maps = JSON.parse(readFileSync(new URL("../data/game/maps.json", import.meta.url), "utf8")), data = prepareMapData(maps, []);
  const labels = JSON.parse(readFileSync(new URL("labels.json", DIR), "utf8")), t = { closed: [0, 0], open: [0, 0] };
  for (const [f, l] of Object.entries(labels)) {
    const r = readAnyMap(decodePng(readFileSync(new URL(`png/${f.replace(".jpg", ".png")}`, DIR))), data, { maxFrac: 1 });
    const got = r.read ? `${r.read.street} ${l.state === "closed" ? ":" : "/"} ${r.read.name}` : null;
    t[l.state][1]++; if (got === l.text) t[l.state][0]++; else assert.ok(got === null, `${f}: a wrong read ${got} (a miss must be null, never a wrong map)`);
  }
  assert.equal(t.open[0], t.open[1]);                       // 7 of 7
  assert.ok(t.closed[0] >= t.closed[1] - 1, `closed ${t.closed}`);   // 10 of 11: closed-03 is a darkened fade frame (null; the vote holds the old map)
});
