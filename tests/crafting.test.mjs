import assert from "node:assert/strict";
import { parseCrafting } from "../lib/crafting.mjs";
const t = `## Smithing
Collapse all76 recipes
Materials
Level 1(2 recipes)Bronze Ingot
+3 EXP
-Bronze Orex5
Cost100 meso
Iron Ingot
+3 EXP
-Iron Orex5
Cost100 meso
Equipment
Level 1(1 recipe)Metal Koif
+20 EXP
-Bronze Koifx1
-Iron Ingotx2
Cost1,000 meso
Level 10(9 recipes)Not available yet
Some Helm
+50 EXP
-Iron Ingotx9
Cost9,000 meso
## Weaponcrafting
Equipment
Level 9(1 recipe)Steel Avarice
+40 EXP
-Steel Ingotx5
Cost50,000 meso`;
const r = parseCrafting(t);
assert.equal(r.length, 5);
assert.deepEqual(r[2], { discipline: "Smithing", kind: "Equipment", level: 1, name: "Metal Koif", exp: 20, ingredients: [{ name: "Bronze Koif", qty: 1 }, { name: "Iron Ingot", qty: 2 }], cost: 1000, available: true, makes: 1 });
assert.equal(r[3].available, false); assert.equal(r[4].discipline, "Weaponcrafting");
console.log("crafting: passed");
