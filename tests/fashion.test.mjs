import assert from "node:assert/strict";
import { readLiteral, parseFashionText } from "../lib/fashion.mjs";
const lit = readLiteral("x={a:`b`,c:[1,2e3,!0],d:{e:\"f\"}}", 2).value;
assert.deepEqual(lit, { a: "b", c: [1, 2000, true], d: { e: "f" } });
const t = "var e={crates:[{id:`mystery-2026-12-02`,source:`https://x`,opensOn:`2026-12-02T08:00:00Z`,closesAt:`2026-12-16T07:59:00Z`,offers:[{quantity:1,price:3500},{quantity:11,price:35e3}],period:6,rewards:[{name:`Frog Claw`,rateBps:200,resourceId:1702099}]}]};{\"id\":20034,\"name\":\"Almond Face\",\"slot\":\"face\",\"gender\":0}";
const r = parseFashionText(t);
assert.equal(r.crates.length, 1); assert.equal(r.crates[0].period, 6); assert.equal(r.crates[0].rewards[0].rateBps, 200); assert.equal(r.items[0].name, "Almond Face");
console.log("fashion: passed");
