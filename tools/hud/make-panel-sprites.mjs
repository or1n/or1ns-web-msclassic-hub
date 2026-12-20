// Cuts the dark panel and the HP / MP / EXP label pictures of the classic status bar out of our own game extract, so the web HUD can draw the same panel and labels as the game:
//   node tools/hud/make-panel-sprites.mjs
//   data/sprites/hud/gauge/panel.png            the dark rounded bar behind the gauges (canvas:backgrnd1, x 209..562, y 29..62), a 9-slice (8 px corners)
//   data/sprites/hud/gauge/label-{hp,mp,exp}.png the "HP", "MP", "EXP" words (canvas:gaugeLabel, cut by its transparent gaps)
//   data/game/panel-sprites.json                sizes and slice
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode, encode } from "../png.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url)), SB = join(HUB, "data/sprites/ui/StatusBar/"), OUT = join(HUB, "data/sprites/hud/gauge/");
mkdirSync(OUT, { recursive: true });
const crop = (im, x0, y0, w, h) => { const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) o[(y * w + x) * 4 + c] = im.rgba[((y0 + y) * im.w + x0 + x) * 4 + c]; return o; };
const bg = decode(SB + "canvas_backgrnd1.png"), P = { x: 209, y: 29, w: 354, h: 34 };
writeFileSync(OUT + "panel.png", encode(P.w, P.h, crop(bg, P.x, P.y, P.w, P.h)));
writeFileSync(OUT + "lv-badge.png", encode(74, 34, crop(bg, 3, 29, 74, 34)));
const lab = decode(SB + "canvas_gaugeLabel.png"), colHas = (x) => { for (let y = 0; y < lab.h; y++) if (lab.rgba[(y * lab.w + x) * 4 + 3] > 0) return true; return false; };
const runs = []; let s = -1;
for (let x = 0; x <= lab.w; x++) { const on = x < lab.w && colHas(x); if (on && s < 0) s = x; if (!on && s >= 0) { if (runs.length && x - 0 && s - runs[runs.length - 1][1] <= 2) runs[runs.length - 1][1] = x; else runs.push([s, x]); s = -1; } }
const names = ["hp", "mp", "exp"], meta = { source: "UI/UI_000.wz/StatusBar.img (canvas:backgrnd1, canvas:gaugeLabel)", panel: { ...P, slice: 8 }, labels: {} };
if (runs.length !== 3) throw new Error("expected 3 label words, found " + runs.length);
runs.forEach(([a, b], i) => { let y0 = lab.h, y1 = -1; for (let y = 0; y < lab.h; y++) for (let x = a; x < b; x++) if (lab.rgba[(y * lab.w + x) * 4 + 3] > 0) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  writeFileSync(OUT + `label-${names[i]}.png`, encode(b - a, y1 - y0 + 1, crop(lab, a, y0, b - a, y1 - y0 + 1))); meta.labels[names[i]] = { w: b - a, h: y1 - y0 + 1 }; });
writeFileSync(join(HUB, "data/game/panel-sprites.json"), JSON.stringify(meta, null, 1) + "\n");
console.log("wrote panel.png and", JSON.stringify(meta.labels));
