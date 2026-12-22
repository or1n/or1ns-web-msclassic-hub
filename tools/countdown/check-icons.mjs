// Checks the buff icon matcher (formulas/buff-icons.mjs) against every saved recording.
//   node tools/countdown/check-icons.mjs  ->  data/logs/icon-match-check.json
// Each recording is one buff; every few frames are sampled on the icon's 32 x 32 grid and the matcher must name that buff's picture
// (buffs that draw the same picture count as one) and the shade level must fall as the buff runs out.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decode } from "../png.mjs";
import { buildBank, identify, isThisBuff, renderLook, N } from "../../../maple-watch/formulas/buff-icons.mjs";
import { prepare, readCountdown, cellsFromRgb, digitCells } from "../../../maple-watch/formulas/countdown.mjs";

const HUB = fileURLToPath(new URL("../../", import.meta.url)), D = join(HUB, "data/"), REC = D + "mwatch/recordings/";
const H = JSON.parse(readFileSync(D + "game/hud.json", "utf8")), pics = [];
for (const s of H.buffs.skills) if (s.icon?.sprite) pics.push({ id: s.id, name: s.name, im: decode(D + s.icon.sprite), ox: -s.icon.originX, oy: N - s.icon.originY });
for (const s of H.buffs.items) if (existsSync(D + `sprites/hud/buff-items/${s.id}.png`)) pics.push({ id: s.id, name: s.name, im: decode(D + `sprites/hud/buff-items/${s.id}.png`), ox: -s.originX, oy: N - s.originY });
const shades = [...Array(16).keys()].map((k) => decode(D + `sprites/ui/SkillIcon/CoolTime/${k}.png`)), plate = decode(D + "sprites/ui/BuffIcon/IconBase/0.png");
const bank = buildBank({ plate, shades, pics }), P = prepare(JSON.parse(readFileSync(D + "game/countdown-digits.json", "utf8")));
const sample = (im, ox, oy, scale) => { const s = scale ?? im.w / N, px = new Float32Array(N * N * 3); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const cx = Math.min(im.w - 1, Math.max(0, Math.floor(ox + (x + 0.5) * s))), cy = Math.min(im.h - 1, Math.max(0, Math.floor(oy + (y + 0.5) * s))), i = (cy * im.w + cx) * 4; for (let c = 0; c < 3; c++) px[(y * N + x) * 3 + c] = im.rgba[i + c]; } return px; };
// Pumpkin Pie: its box is 232 px for the first 31 frames and then grows to 252 and 264 px, so only those 31 frames are checked, with the
// scale and offset found by laying the icon over the frame.
/** @type {Array<[string, string, { frames: number, scale: number, ox: number, oy: number }?]>} */
const tests = [["20261207-155630_Claw-Booster", "Claw Booster"], ["20261207-171435_Haste", "Haste"], ["20261207-174331_Warrior-Potion", "Warrior Potion"], ["20261207-171806_Speed-Potion", "Speed Potion"], ["20261207-172942_Pumpkin-Pie", "Pumpkin Pie", { frames: 31, scale: 7.975, ox: -24, oy: -8 }], ["20261211-220208_Haste-live", "Haste"], ["20261211-220249_Claw-Booster-live", "Claw Booster"]];
const out = { note: "identified = frames where the matcher named the right picture; the potions differ by colour (Warrior purple, Magic blue, Sniper pink, Dexterity orange, Speed red)", recordings: {} };
for (const [dir, name, fixed] of tests) {
  const own = pics.find((p) => p.name === name), ownGroup = bank.looks.find((l) => l.id === own.id).group;
  const files = readdirSync(REC + dir).filter((f) => /^f\d+_[\d.]+s\.png$/.test(f)).sort().slice(0, fixed?.frames ?? 1e9), w = decode(REC + dir + "/" + files[0]).w, reach = Math.ceil((w / N) * 1.5);
  let off = fixed ? { e: 0, ox: fixed.ox, oy: fixed.oy } : { e: 1e9, ox: 0, oy: 0 };                                // the capture box is never exactly the icon: the shift that fits the first frames
  for (let ox = fixed ? 1 : -reach; ox <= (fixed ? 0 : reach); ox++) for (let oy = -reach; oy <= reach; oy++) { let e = 0; for (const f of files.slice(0, 3)) { const px = sample(decode(REC + dir + "/" + f), ox, oy); e += Math.min(...[-1, 0, 1, 2].map((k) => { const r = renderLook(plate, own, shades, k); let s = 0; for (let q = 0; q < N * N * 3; q++) s += Math.abs(px[q] - r[q]); return s; })); } if (e < off.e) off = { e, ox, oy }; }
  let hit = 0, n = 0, sure = 0, other = 0; const wrong = {}, ks = [], stranger = pics.find((p) => bank.groupOf.get(p.id) !== ownGroup && p.name === (name === "Haste" ? "Claw Booster" : "Haste")); const step = Math.max(1, Math.floor(files.length / 40));
  for (let i = 0; i < files.length; i += step) { const patch = sample(decode(REC + dir + "/" + files[i]), off.ox, off.oy, fixed?.scale), r = identify(patch, bank, digitCells(readCountdown(cellsFromRgb(patch), P), P)); n++; if (r.group === ownGroup) { hit++; ks.push(r.k); } else wrong[r.name] = (wrong[r.name] || 0) + 1;
    const ex = digitCells(readCountdown(cellsFromRgb(patch), P), P); if (isThisBuff(patch, bank, own.id, ex)) sure++; if (stranger && isThisBuff(patch, bank, stranger.id, ex)) other++; }
  let fall = 0; for (let i = 1; i < ks.length; i++) if (ks[i] <= ks[i - 1] + 1) fall++;
  out.recordings[dir] = { buff: name, capture: w, offset: [off.ox, off.oy], identified: `${hit}/${n}`, confirmedAsItself: `${sure}/${n}`, wronglyConfirmedAs: { [stranger?.name ?? "-"]: `${other}/${n}` }, mistakenFor: wrong, shadeFallsAsTimeRuns: `${fall}/${Math.max(0, ks.length - 1)}` };
  console.log(name.padEnd(15), dir.slice(0, 15), "capture", w, "identified", `${hit}/${n}`, "confirmed", `${sure}/${n}`, "wrongly confirmed as", stranger?.name, `${other}/${n}`, "shade falls", `${fall}/${Math.max(0, ks.length - 1)}`, JSON.stringify(wrong));
}
writeFileSync(D + "logs/icon-match-check.json", JSON.stringify(out, null, 1));
