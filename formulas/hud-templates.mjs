// The HUD template set (ROADMAP E1): every element the readers match against, as a file in our own game extract plus its record in data/game/hud.json.
// `checkTemplates(hub)` returns the list of problems (empty when the set is complete and every size matches the table in msclassic/docs/OVERLAY-TRACKERS.md §3).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decode } from "../tools/png.mjs";

/** @type {[string, string, number, number][]} [what, sprite path under data/, width, height] from OVERLAY-TRACKERS §3 and §0 (anchors). */
export const EXPECTED = [
  ["classic bar (anchor)", "sprites/ui/StatusBar/backgrnd.png", 800, 73],
  ["HP gauge fill", "sprites/ui/StatusBar/gauge/layer_gaugeHp.png", 105, 14],
  ["MP gauge fill", "sprites/ui/StatusBar/gauge/layer_gaugeMp.png", 105, 14],
  ["EXP gauge fill", "sprites/ui/StatusBar/gauge/layer_gaugeExp.png", 115, 14],
  ["level digit 0", "sprites/ui/StatusBar/lvNumber/0.png", 11, 13],
  ["gauge digit 0", "sprites/ui/StatusBar/gauge/number/0.png", 5, 7],
  ["inventory window (anchor)", "sprites/ui/Item/backgrnd.png", 209, 289],
  ["panel", "sprites/hud/gauge/panel.png", 354, 34],
  ["HP word", "sprites/hud/gauge/label-hp.png", 18, 13],
  ["font: client text", "sprites/hud/font/NotoSansKRMedium.ttf", 0, 0],
  ["font: gauge digits", "sprites/hud/fonts/statusbar-gauge.png", 0, 0],
  ["font: item count", "sprites/hud/fonts/item-count.png", 0, 0],
  ["font: cooldown (large)", "sprites/hud/fonts/cooldown-large.png", 0, 0],
];

export function checkTemplates(hub) {
  const bad = [], data = join(hub, "data");
  for (const [what, rel, w, h] of EXPECTED) {
    const f = join(data, rel); if (!existsSync(f)) { bad.push(`${what}: ${rel} is missing`); continue; }
    if (rel.endsWith(".png") && w) { const im = decode(f); if (im.w !== w || im.h !== h) bad.push(`${what}: ${rel} is ${im.w}x${im.h}, expected ${w}x${h}`); }
  }
  const hudFile = join(data, "game/hud.json"); if (!existsSync(hudFile)) return [...bad, "game/hud.json is missing"];
  const hud = JSON.parse(readFileSync(hudFile, "utf8"));
  for (const k of ["statusBar", "statusBar3", "inventory", "quickSlot"]) if (!hud.layouts?.[k]) bad.push(`hud.json has no layout "${k}"`);
  if (!hud.fonts || Object.keys(hud.fonts).length < 15) bad.push("hud.json lists fewer than 15 fonts");
  return bad;
}
