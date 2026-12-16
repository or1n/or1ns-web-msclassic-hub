// Cuts the game's own HP, MP and EXP gauge frames out of the status bar's cover picture (one 338 x 16 sheet with the three frames side by side) into separate
// files, so the web HUD and BWatcher can draw the overlay from real game sprites:   node tools/hud/make-gauge-sprites.mjs
//   data/sprites/hud/gauge/frame-{hp,mp,exp}.png     the frame with its 1 px border (107 x 16, 107 x 16, 117 x 16)
//   data/sprites/hud/gauge/fill-{hp,mp,exp}.png      the fill, inside the frame at (1, 1) (105 x 14, 105 x 14, 115 x 14)
//   data/game/gauge-sprites.json                      sizes, where the fill sits and how the frame stretches (3 slices: 4 px caps)
// The pictures come from our own game extract (data/sprites/ui/StatusBar), nothing from a site.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode, encode } from "../png.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url)), SB = join(HUB, "data/sprites/ui/StatusBar/"), OUT = join(HUB, "data/sprites/hud/gauge/");
mkdirSync(OUT, { recursive: true });
const cover = decode(SB + "layer_gaugeCover.png");   // { w, h, rgba }
const SLOTS = { hp: [0, 107], mp: [108, 107], exp: [221, 117] };
const crop = (img, x0, w) => { const out = new Uint8Array(w * img.h * 4); for (let y = 0; y < img.h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) out[(y * w + x) * 4 + c] = img.rgba[(y * img.w + x0 + x) * 4 + c]; return out; };
const meta = { source: "UI/UI_000.wz/StatusBar.img (layer:gaugeCover, gauge/layer:gaugeHp, gaugeMp, gaugeExp)", slice: { left: 4, right: 4 }, bars: {} };
for (const [kind, [x0, w]] of Object.entries(SLOTS)) {
  writeFileSync(OUT + `frame-${kind}.png`, encode(w, cover.h, crop(cover, x0, w)));
  copyFileSync(SB + `gauge/layer_gauge${kind[0].toUpperCase()}${kind.slice(1)}.png`, OUT + `fill-${kind}.png`);
  const fill = decode(OUT + `fill-${kind}.png`);
  meta.bars[kind] = { frame: { w, h: cover.h }, fill: { w: fill.w, h: fill.h, x: 1, y: 1 } };
}
writeFileSync(join(HUB, "data/game/gauge-sprites.json"), JSON.stringify(meta, null, 1) + "\n");
console.log("wrote", Object.keys(SLOTS).map((k) => `frame-${k}.png ${SLOTS[k][1]}x${cover.h}`).join(", "));
