// Builds data/game/minimap-signatures.json: one small luminance grid per map minimap sprite of the owner's own game extract
// (data/sprites/map/minimap/<mapId>.png). The grids are what the map reader compares the on-screen picture with. data/ stays private.
import { readdirSync, writeFileSync } from "node:fs";
import { decode } from "./png.mjs";
import { lumaGrid } from "../../maple-watch/formulas/minimap-panel.mjs";

const dir = new URL("../data/sprites/map/minimap/", import.meta.url), out = new URL("../data/game/minimap-signatures.json", import.meta.url);
const rows = [];
for (const f of readdirSync(dir)) {
  const id = Number(f.replace(/\.png$/, "")); if (!Number.isInteger(id)) continue;
  const p = decode(new URL(f, dir)); rows.push({ id, w: p.w, h: p.h, sig: [...lumaGrid({ width: p.w, height: p.h, data: p.rgba })].map((v) => Math.round(v)) });
}
writeFileSync(out, JSON.stringify(rows));
console.log(`minimap signatures: ${rows.length} sprites -> data/game/minimap-signatures.json`);
