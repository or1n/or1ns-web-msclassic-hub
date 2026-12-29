// Extracts the game's own mouse cursor (UI/Basic.img/Cursor) and the spinning meso coin (Item/Special/0900.img/09000001,
// used as the busy cursor, since the game's cursor set has none) from the installed game files (read-only) into
// shared/design/cursors/maplestory/game: one PNG per frame plus game.json with each frame's origin (the hotspot: the pixel
// the game puts on the mouse position) and delay in ms. The art is Nexon's.
// Usage: node extract-cursors.mjs [--data <game Data folder>] [--out <folder>]
// Then:  node shared/scripts/cursors/build-cursors.mjs && node shared/scripts/cursors/build-sheet.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GameFiles, frames } from './sprites-lib.mjs';
import { getPath } from './wz-reader.mjs';
import { decodeCanvas, encodePng } from './image.mjs';

const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const OUT = fileURLToPath(new URL('../../../../../shared/design/cursors/maplestory/game', import.meta.url));
// 0 normal, 1 clickable (mouse button flashes), 2 dice, 3 house, 5 pick up (hand closes), 6 present,
// 7/9 vertical arrows (animated/still), 8/10 horizontal arrows, 11 holding (fist), 12 pressed, 14-16 magnifier.
const STATES = Array.from({ length: 17 }, (_, i) => i);
const SOURCE = 'game files: UI/Basic.img/Cursor and Item/Special/0900.img/09000001 (art by Nexon)';

/** Returns { manifest, files: Map(name -> png), problems } for the cursor states and the coin. */
export function readCursors(gf) {
  const files = new Map(), manifest = { source: SOURCE }, problems = [];
  const jobs = [
    ...STATES.map((s) => ({ key: String(s), dir: 'UI', img: 'Basic.img', path: `Cursor/${s}` })),
    { key: 'meso', dir: 'Item/Special', img: '0900.img', path: '09000001/iconRaw' },
  ];
  for (const { key, dir, img, path } of jobs) {
    const src = gf.parse(dir, img);
    const node = src && getPath(src.tree, path);
    if (!node) { problems.push(`${key}: not in the game data`); continue; }
    const list = [];
    for (const f of frames(src.tree, node, path.split('/'))) {
      const hit = gf.resolve(src, f.node);
      if (!hit) { problems.push(`${key}/${f.index}: no pixels`); continue; }
      const { rgba, width, height } = decodeCanvas(hit.buf, hit.px);
      const file = `${key}_${f.index}.png`;
      files.set(file, encodePng(rgba, width, height));
      list.push({ file, w: width, h: height, ox: f.node.origin?.x ?? 0, oy: f.node.origin?.y ?? 0, ms: f.node.delay ?? 0 });
    }
    manifest[key] = { frames: list };
  }
  return { manifest, files, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
  const out = resolve(arg('--out', OUT));
  const { manifest, files, problems } = readCursors(new GameFiles(arg('--data', DATA)));
  for (const p of problems) console.log('problem: ' + p);
  if (!files.size) { console.log('nothing extracted; nothing written'); process.exit(1); }
  mkdirSync(out, { recursive: true });
  for (const [name, png] of files) writeFileSync(join(out, name), png);
  writeFileSync(join(out, 'game.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${files.size} frames of ${Object.keys(manifest).length - 1} cursors written to ${out}`);
  if (problems.length) process.exit(1);
}
