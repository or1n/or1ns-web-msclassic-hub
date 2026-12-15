// The number fonts of the game's status bars, as small masks the HP / MP / EXP reader can match against.
//   node tools/vitals/build-fonts.mjs  ->  data/game/vitals-fonts.json
// Source: the bitmap fonts the extract holds (data/game/hud.json, fonts). The text is white with a soft black shadow, so a glyph's "ink" is its white pixels.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode } from "../png.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url)), D = join(HUB, "data/");
const hud = JSON.parse(readFileSync(D + "game/hud.json", "utf8"));
// which font draws what: the HP and MP numbers ("cur/max") and the EXP line ("cur[12.34%]") on the two status bars
const FONTS = { "mainbar-gauge": "HP and MP numbers on the status box", "mainbar800-gauge": "HP and MP numbers on the 800 x 600 status box", "mainbar-exp": "EXP number and percent on the EXP bar", "statusbar-gauge": "HP, MP and EXP on the classic bar" };
// The glyphs are cut from each font's atlas picture (hud/fonts/<font>.png, made by extract-hud from the decoded glyphs), not from the per-glyph sprite files:
// the extractor named those after the character with every sign turned into "_", so "[", "]", "/" and "%" all landed in one file.
const out = { note: "ink = the white pixels of each glyph; 1 = ink. Matched against the white pixels of a screen picture at the game's own size. atlas + atlasX = where the glyph is in the font's picture.", fonts: {} };
for (const [name, meaning] of Object.entries(FONTS)) {
  const f = hud.fonts[name]; if (!f) continue; const atlas = decode(D + f.atlas), glyphs = [];
  for (const [key, cell] of Object.entries(f.cells)) {
    const g = f.glyphs[key], rows = [];
    for (let y = 0; y < cell.h; y++) { let r = ""; for (let x = 0; x < cell.w; x++) { const i = (y * atlas.w + cell.x + x) * 4; r += atlas.rgba[i + 3] >= 200 && atlas.rgba[i] >= 230 && atlas.rgba[i + 1] >= 230 && atlas.rgba[i + 2] >= 230 ? "1" : "0"; } rows.push(r); }
    glyphs.push({ ch: g.char, w: cell.w, h: cell.h, ox: -(g.originX || 0), oy: -(g.originY || 0), atlasX: cell.x, rows });
  }
  out.fonts[name] = { meaning, atlas: "/data/" + f.atlas, height: Math.max(...glyphs.map((q) => q.h + Math.max(0, q.oy))), glyphs };
}
writeFileSync(D + "game/vitals-fonts.json", JSON.stringify(out));
console.log(Object.entries(out.fonts).map(([k, f]) => `${k}: ${f.glyphs.length} glyphs, ${f.height} px tall`).join(" | "));
