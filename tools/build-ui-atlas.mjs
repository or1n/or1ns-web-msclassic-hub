// Builds the MapleStory UI sprite atlas from the hub's own game extract (data/sprites/ui). Node built-ins only.
//
//   node tools/build-ui-atlas.mjs            -> data/sprites/ui-atlas/   (PRIVATE, git-ignored: Nexon art)
//   node tools/build-ui-atlas.mjs --demo     -> ../../../../shared/design/maple/demo/   (committed: flat, non-Nexon stand-ins, same layout)
//
// Output: atlas.png + atlas.json (rects at 1x, no resampling), parts/*.png (pieces for border-image and scrollbars),
// atlas.css (custom properties the shared maple-ui.css components read). Pixels are copied 1:1; scaling happens in the browser
// with image-rendering: pixelated (see shared/design/maple-ui.css). Policy: shared/design/maple/README.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decode, encode } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const demo = process.argv.includes("--demo");
const UI = join(here, "..", "data", "sprites", "ui");
const OUT = demo ? join(here, "..", "..", "..", "..", "shared", "design", "maple", "demo") : join(here, "..", "data", "sprites", "ui-atlas");
const BASE = demo ? "/shared/design/maple/demo/" : "/data/sprites/ui-atlas/";

/** @type {Map<string, {w:number,h:number,rgba:Uint8Array}>} */ const sprites = new Map();
const add = (name, rel) => { sprites.set(name, decode(join(UI, rel + ".png"))); };

// ---- atlas sprites ----
const BTN = { normal: "normal", hover: "mouseOver", pressed: "pressed", disabled: "disabled" };
for (const [k, d] of Object.entries(BTN)) add(`btn-src-${k}`, `Basic/BtOK2/${d}/0`);
for (let i = 0; i < 4; i++) add(`check-${i}`, `Basic/CheckBox/0/${i}`);
for (const [k, d] of Object.entries({ normal: "normal", hover: "mouseOver", pressed: "pressed", disabled: "disabled", open: "selected" }))
  for (const [i, part] of ["l", "m", "r"].entries()) add(`combo-${k}-${part}`, `Basic/ComboBox/${d}/${i}`);
for (const n of [0, 1]) { add(`tab-l${n}`, `Basic/Tab2/left${n}`); add(`tab-r${n}`, `Basic/Tab2/right${n}`); add(`tab-f${n}`, `Basic/Tab2/fill${n}`); }
for (const n of [0, 1, 2]) add(`tab-m${n}`, `Basic/Tab2/middle${n}`);
for (let i = 0; i < 10; i++) add(`digit-${i}`, `Basic/ItemNo/${i}`);
for (const p of ["base", "prev0", "prev1", "prev2", "next0", "next1", "next2", "thumb0", "thumb1", "thumb2"]) add(`scr-${p}`, `Basic/VScr3/enabled/${p}`);
for (const s of ["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"]) add(`frame-${s}`, `UIToolTip/Item/Frame2/${s}`);
for (const st of ["normal", "pressed"]) for (const p of ["left", "mid", "right"]) add(`bar-${st}-${p}`, `Basic/DragBar/${st}/${p}`);
add("close-normal", "Basic/BtClose/normal/0"); add("close-hover", "Basic/BtClose/mouseOver/0"); add("close-pressed", "Basic/BtClose/pressed/0");
sprites.set("gauge-frame", decode(join(UI, "..", "hud", "gauge", "frame-exp.png")));
sprites.set("gauge-fill", decode(join(UI, "..", "hud", "gauge", "fill-exp.png")));

// ---- helpers ----
const blit = (dst, dw, src, x, y) => { for (let r = 0; r < src.h; r++) dst.set(src.rgba.subarray(r * src.w * 4, (r + 1) * src.w * 4), ((y + r) * dw + x) * 4); };
const compose = (cells, w, h) => { const rgba = new Uint8Array(w * h * 4); for (const [s, x, y] of cells) blit(rgba, w, s, x, y); return { w, h, rgba }; };

// Game buttons carry their label in the picture. A generic button is the same frame with the label painted out: the middle of each
// row takes the colour of the pixel just inside the left edge (keeps the vertical gradient and the border), built at 1x here.
const blank = (src, edge = 5) => {
  const out = { w: src.w, h: src.h, rgba: new Uint8Array(src.rgba) };
  for (let y = edge; y < src.h - edge; y++) { const k = (y * src.w + edge) * 4; for (let x = edge; x < src.w - edge; x++) out.rgba.set(src.rgba.subarray(k, k + 4), (y * src.w + x) * 4); }
  return out;
};

const parts = new Map();
for (const k of Object.keys(BTN)) parts.set(`btn-${k}`, blank(sprites.get(`btn-src-${k}`)));
const F = (n) => sprites.get(`frame-${n}`);
parts.set("frame-tip", compose([[F("nw"), 0, 0], [F("n"), 13, 0], [F("ne"), 14, 0], [F("w"), 0, 13], [F("c"), 13, 13], [F("e"), 14, 13], [F("sw"), 0, 14], [F("s"), 13, 14], [F("se"), 14, 14]], 27, 27));
for (const st of ["normal", "pressed"]) { const l = sprites.get(`bar-${st}-left`), m = sprites.get(`bar-${st}-mid`), r = sprites.get(`bar-${st}-right`); parts.set(`titlebar-${st}`, compose([[l, 0, 0], [m, 8, 0], [r, 9, 0]], 17, 30)); }
for (const p of ["base", "prev0", "next0", "thumb0", "thumb1", "thumb2"]) parts.set(`scr-${p}`, sprites.get(`scr-${p}`));
parts.set("gauge-frame", sprites.get("gauge-frame")); parts.set("gauge-fill", sprites.get("gauge-fill"));
for (const k of Object.keys(BTN)) sprites.delete(`btn-src-${k}`);   // the labelled originals are not needed in the atlas
for (const k of Object.keys(BTN)) sprites.set(`btn-${k}`, parts.get(`btn-${k}`));
for (const s of ["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"]) sprites.delete(`frame-${s}`);

// ---- demo mode: flat stand-ins with the same size and transparency, never the art ----
const TONE = { btn: [200, 110, 30], tab: [150, 105, 60], check: [210, 190, 150], combo: [90, 100, 125], digit: [240, 225, 190], scr: [95, 85, 70], bar: [200, 110, 30], gauge: [210, 70, 60], frame: [60, 52, 44], close: [180, 70, 50] };
const flat = (name, s) => {
  const t = TONE[name.split("-")[0]] || [128, 128, 128], rgba = new Uint8Array(s.rgba.length);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const i = (y * s.w + x) * 4; if (s.rgba[i + 3] < 16) continue;
    const e = x === 0 || y === 0 ? 40 : x === s.w - 1 || y === s.h - 1 ? -40 : 0;
    rgba.set([t[0] + e, t[1] + e, t[2] + e, 255], i);
  }
  return { w: s.w, h: s.h, rgba };
};

// ---- shelf pack (rows of at most 256 px) ----
const names = [...sprites.keys()];
let x = 0, y = 0, rowH = 0; const AW = 256, rects = {};
for (const n of names) { const s = sprites.get(n); if (x + s.w > AW) { x = 0; y += rowH; rowH = 0; } rects[n] = { x, y, w: s.w, h: s.h }; x += s.w; rowH = Math.max(rowH, s.h); }
const AH = y + rowH, atlas = new Uint8Array(AW * AH * 4);
for (const n of names) { const s = demo ? flat(n, sprites.get(n)) : sprites.get(n); blit(atlas, AW, s, rects[n].x, rects[n].y); }

mkdirSync(join(OUT, "parts"), { recursive: true });
writeFileSync(join(OUT, "atlas.png"), encode(AW, AH, atlas));
writeFileSync(join(OUT, "atlas.json"), JSON.stringify({ w: AW, h: AH, demo, sprites: rects }, null, 1) + "\n");
for (const [n, s] of parts) { const p = demo ? flat(n.replace("frame-tip", "frame-tip"), s) : s; writeFileSync(join(OUT, "parts", n + ".png"), encode(p.w, p.h, p.rgba)); }

// ---- atlas.css: one custom property per sprite (position, size) and per part (url + size). Scale is --ms-scale (default 1). ----
const L = [`/* Generated by hub/tools/build-ui-atlas.mjs${demo ? " --demo (flat stand-ins, not game art)" : ""}. Do not edit. */`, ":root {", `  --ms-atlas: url("${BASE}atlas.png");`, `  --ms-atlas-w: ${AW}; --ms-atlas-h: ${AH};`];
for (const [n, r] of Object.entries(rects)) L.push(`  --ms-s-${n}-x: ${r.x}; --ms-s-${n}-y: ${r.y}; --ms-s-${n}-w: ${r.w}; --ms-s-${n}-h: ${r.h};`);
for (const [n, s] of parts) L.push(`  --ms-p-${n}: url("${BASE}parts/${n}.png"); --ms-p-${n}-w: ${s.w}; --ms-p-${n}-h: ${s.h};`);
L.push("}", "");
// sprite digits: .ms-num > .ms-d.ms-d0 .. .ms-d9 (width of each glyph differs, "1" is narrower)
L.push(`.ms-d { display: inline-block; vertical-align: top; image-rendering: pixelated; background-image: var(--ms-atlas); background-repeat: no-repeat; background-size: calc(${AW}px * var(--ms-scale, 1)) calc(${AH}px * var(--ms-scale, 1)); }`);
for (let i = 0; i < 10; i++) { const r = rects[`digit-${i}`]; L.push(`.ms-d${i} { width: calc(${r.w}px * var(--ms-scale, 1)); height: calc(${r.h}px * var(--ms-scale, 1)); background-position: calc(-${r.x}px * var(--ms-scale, 1)) calc(-${r.y}px * var(--ms-scale, 1)); }`); }
if (!demo) L.push(`/* the game's own Korean-capable UI face from the extract (Noto Sans KR, SIL OFL): opt-in --ms-font-game */`, `@font-face { font-family: "Noto Sans KR Game"; src: url("/data/sprites/hud/font/NotoSansKRMedium.ttf") format("truetype"); font-display: swap; }`, ":root { --ms-font-game: \"Noto Sans KR Game\", Arial, Arimo, \"Segoe UI\", sans-serif; }");
L.push("");
writeFileSync(join(OUT, "atlas.css"), L.join("\n"));
console.log(`${demo ? "demo " : ""}atlas ${AW}x${AH}, ${names.length} sprites, ${parts.size} parts -> ${OUT}`);
