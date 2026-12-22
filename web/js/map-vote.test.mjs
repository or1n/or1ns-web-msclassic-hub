import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMapVote, snapMapName, editDistance, channelOf } from "./map-vote.mjs";

const MAPS = JSON.parse(readFileSync(new URL("../../data/game/maps.json", import.meta.url), "utf8")).map((m) => ({ id: m.id, name: m.name, street: m.street || "" }));
const fm = (n) => MAPS.find((m) => m.name === `Free Market <${n}>`);
const OTHERS = MAPS.filter((m) => /^Free Market <\d+>$/.test(m.name) && m.id !== fm(16).id);
const read = (m, confidence = 0.9) => ({ id: m.id, name: m.name, street: m.street, confidence });

test("editDistance and channelOf", () => {
  assert.equal(editDistance("kitten", "sitting"), 3);
  assert.equal(channelOf("Free Market <16>"), "16"); assert.equal(channelOf("Henesys"), "");
});

test("snap: Hidden Street Free Market <16> with title noise", () => {
  const want = fm(16).id;
  for (const t of ["Hidden Street Free Market <16>", "hidden street free market <16>", "Free Market <16>", "Hidden Street Free Markei <16>", "Hidden Street  Free Market <16"]) assert.equal(snapMapName(t, MAPS)?.map.id, want, t);
});
test("snap: a wrong channel digit is never fuzzy-matched", () => {
  assert.notEqual(snapMapName("Free Market <16>", MAPS)?.map.id, fm(1).id);
  assert.equal(snapMapName("Free Market <99>", MAPS), null);
  assert.equal(snapMapName("zzzz qqqq", MAPS), null);
});

test("vote: stray misreads (other channel, nulls, low confidence) never switch the map", () => {
  const v = createMapVote({ maps: MAPS }); let t = 1000, switches = 0;
  const seq = []; for (let i = 0; i < 60; i++) seq.push(i % 9 === 4 ? read(fm(11)) : i % 7 === 3 ? null : i % 11 === 5 ? read(fm(16), 0.3) : read(fm(16)));
  for (const r of seq) { const o = v.push(r, (t += 1000)); if (o.changed) switches++; assert.ok(o.current === null || o.current.id === fm(16).id); }
  assert.equal(switches, 1); assert.equal(v.current.id, fm(16).id);
});
test("vote: 100 % correct over 300 noisy frames at 1 fps and at 10 fps", () => {
  for (const fps of [1, 5, 10]) {
    const v = createMapVote({ maps: MAPS }); v.setRate(fps); const bad = []; let right = 0, n = 0, t = 0, seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 300; i++) {
      const x = rnd(), r = x < 0.12 ? null : x < 0.2 ? read(OTHERS[Math.floor(rnd() * OTHERS.length)]) : read(fm(16), 0.8 + rnd() * 0.2);
      const o = v.push(r, (t += 1000 / fps)); if (i >= 5) { n++; if (o.current?.id === fm(16).id) right++; else bad.push(i + ":" + o.current?.id); }
    }
    assert.equal(right, n, `fps ${fps} bad=${bad.join(",")}`);
  }
});
test("vote: holds the last good map while reads fail, drops it after holdMs, switches on a real change", () => {
  const v = createMapVote({ maps: MAPS, holdMs: 10_000 }); let t = 0;
  for (let i = 0; i < 5; i++) v.push(read(fm(16)), (t += 1000));
  for (let i = 0; i < 6; i++) { const o = v.push(null, (t += 1000)); assert.equal(o.current?.id, fm(16).id); }
  assert.equal(v.push(null, (t += 10_000)).current, null);
  for (let i = 0; i < 6; i++) v.push(read(fm(3)), (t += 1000)); assert.equal(v.current.id, fm(3).id);
});
test("vote: raw text reads are snapped to the list", () => {
  const v = createMapVote({ maps: MAPS }); let t = 0;
  for (let i = 0; i < 4; i++) v.push({ text: "Hidden Street Free Market <16>", confidence: 0.95 }, (t += 1000));
  assert.equal(v.current.id, fm(16).id);
});
