// Search node paths in every .img of a folder (read-only). Prints matching paths with canvas size/origin.
// Usage: node find-nodes.mjs <dir> <regex> [imgRegex]
import { GameFiles } from './sprites-lib.mjs';
import { decodeCanvas } from './image.mjs';

const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const [dir, re, imgRe = '.'] = process.argv.slice(2);
const rx = new RegExp(re, 'i'), ix = new RegExp(imgRe, 'i');
const gf = new GameFiles(DATA);
for (const { w, path, offset, file } of gf.images(dir)) {
  if (!ix.test(path)) continue;
  let tree; try { tree = w.parseImage(offset); } catch { continue; }
  const src = { buf: w.buf, tree };
  const walk = (node, p) => {
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('_') || !v || typeof v !== 'object') { if (!k.startsWith('_') && rx.test(p + '/' + k)) console.log(`${file}/${path}/${p}/${k} = ${v}`); continue; }
      const q = p ? p + '/' + k : k;
      if (v._type === 'Canvas') {
        if (rx.test(q)) { let s = '?'; try { const r = gf.resolve(src, v); if (r) { const d = decodeCanvas(r.buf, r.px); s = d.width + 'x' + d.height; } } catch {} console.log(`${file}/${path}/${q}: ${s} o=(${v.origin?.x ?? 0},${v.origin?.y ?? 0})`); }
      } else if (v._type === 'Vector') { if (rx.test(q)) console.log(`${file}/${path}/${q}: (${v.x},${v.y})`); }
      else if (!v._type) walk(v, q);
    }
  };
  walk(tree, '');
}
