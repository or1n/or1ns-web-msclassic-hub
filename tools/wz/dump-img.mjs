// Dump the structure of one or more .img files (read-only) as compact text: canvases show
// size/origin/links, scalars show their values. Usage: node dump-img.mjs UI StatusBar.img [path/prefix] [maxDepth]
import { GameFiles } from './sprites-lib.mjs';
import { getPath } from './wz-reader.mjs';
import { decodeCanvas } from './image.mjs';

const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const [dir, img, prefix = '', maxDepth = '12'] = process.argv.slice(2);
const gf = new GameFiles(DATA);
const r = gf.parse(dir, img);
if (!r) { console.log('not found', dir, img); process.exit(1); }
const root = prefix ? getPath(r.tree, prefix) : r.tree;
console.log(`# ${r.file}/${img}${prefix ? '/' + prefix : ''}`);
function size(node) {
  try { const x = gf.resolve(r, node); if (!x) return '?'; const d = decodeCanvas(x.buf, x.px); return `${d.width}x${d.height}`; } catch { return 'err'; }
}
function walk(node, path, depth) {
  if (depth > Number(maxDepth)) return;
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('_')) continue;
    const p = path ? path + '/' + k : k;
    if (v && typeof v === 'object') {
      if (v._type === 'Canvas') {
        const props = Object.entries(v).filter(([a, b]) => !a.startsWith('_') && (typeof b !== 'object' || b?._type === 'Vector')).map(([a, b]) => b?._type === 'Vector' ? `${a}=(${b.x},${b.y})` : `${a}=${b}`);
        console.log(`${p}: canvas ${size(v)} ${props.join(' ')}${v._inlink ? ' in:' + v._inlink : ''}${v._outlink ? ' out:' + v._outlink : ''}`);
        walk(v, p, depth + 1);
      } else if (v._type === 'Vector') console.log(`${p}: (${v.x},${v.y})`);
      else if (v._type === 'UOL') console.log(`${p}: -> ${v.path}`);
      else if (v._type) console.log(`${p}: <${v._type}>`);
      else walk(v, p, depth + 1);
    } else console.log(`${p} = ${v}`);
  }
}
walk(root, '', 0);
