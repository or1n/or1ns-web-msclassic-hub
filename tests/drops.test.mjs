import assert from "node:assert/strict";
import { parseItemSections } from "../lib/item-card.mjs";
const html = `<h2>Dropped By</h2><div data-dropper="700000"><a href="/msclassic/monsters/700000">Mushmom</a><span>Lv. 40</span><span class="font-mono text-maple-text min-w-[2ch] text-center" title="v">9.25</span><div data-best-map="010001005">Best farmed at <a href="/msclassic/maps/010001005">Someone Else's House</a><span> · 1 of 16 spawns (6%)</span></div><div data-dropper-osmlib="true"><a href="x">OSMLib 0.2%</a><span> · About 1 in 500</span></div></div>
<details><summary>Reference drops</summary><div data-dropper="1048" data-dropper-kind="osmlib"><a href="/msclassic/monsters/1048">Jr. Yeti</a><span>Lv. 50</span><div data-best-map="closed">El Nath · Not in initial launch</div></div><div data-dropper="1035" data-dropper-kind="msea"><a href="/msclassic/monsters/1035">Mateon</a><span>Lv. 41</span><span>MSEA</span></div></details>`;
const r = parseItemSections(html);
const m = r.drops.find((d) => d.monster === "Mushmom");
assert.equal(m.votes, 9.25); assert.equal(m.osmlib_pct, 0.2); assert.equal(m.one_in, 500); assert.equal(m.share, 0.06); assert.equal(m.active, true);
assert.equal(r.drops.find((d) => d.monster === "Jr. Yeti").closed_map, "El Nath · Not in initial launch");
assert.equal(r.drops.find((d) => d.monster === "Mateon").source, "MSEA"); assert.equal(r.drops.find((d) => d.monster === "Mateon").active, false);
console.log("drops: passed");
