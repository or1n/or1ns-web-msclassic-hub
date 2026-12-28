// Extract sprites and visual assets from MapleStory Classic game files (read-only) into
// hub/data/sprites/ with a manifest in hub/data/game/sprites.json.
// Usage: node extract-sprites.mjs [gameDataDir] [--only=ui,character,items,mobs,npcs,skills,map] [--out=<folder>]
// --out writes <folder>/sprites and <folder>/game/sprites.json instead of hub/data (for trying things out).
// Character and equip entries also keep their joint points (map) and layer (z); the character preview is composed from them.
import { mkdirSync, writeFileSync, appendFileSync, copyFileSync, existsSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseImgBuffer } from './wz-reader.mjs';
import { MsFile } from './ms-file.mjs';
import { decodeCanvas, encodePng, buildStrip } from './image.mjs';
import { GameFiles, partFields, walkCanvases, frames, resolveUol, safeName, hairColour, hairBase, faceColour, faceBase, skinColour, OWNED_DIRS, mergeManifest, linkedPictures } from './sprites-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const DATA = (args.find(a => !a.startsWith('--')) || 'C:/Nexon/Library/maplestorycw/appdata/Data').replace(/[/]$/, '');
const onlyArg = args.find(a => a.startsWith('--only='));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
const run = phase => !ONLY || ONLY.has(phase);
const outArg = args.find(a => a.startsWith('--out='))?.slice(6);
const ROOT = outArg ? resolve(outArg) : join(here, '../../data');
const OUT = join(ROOT, 'sprites');
const MANIFEST = join(ROOT, 'game/sprites.json');
const LOG = outArg ? join(ROOT, 'wz-sprites.log') : fileURLToPath(new URL('../../../../../data/logs/wz-sprites.log', import.meta.url));
const MINIMAP_SAMPLE = Infinity; // every map with a minimap (was a 40-map sample)

mkdirSync(dirname(LOG), { recursive: true });
const log = (msg, show = false) => {
  const line = `[${new Date().toISOString()}] ${msg}`;
  if (show) console.log(line);
  appendFileSync(LOG, line + '\n');
};
function progress(phase, total) {
  let last = -1;
  return i => {
    const pct = total ? Math.floor(((i + 1) * 100) / total / 10) * 10 : 100;
    if (pct !== last) { last = pct; log(`${phase}: ${pct}% (${i + 1}/${total})`); }
  };
}

const gf = new GameFiles(DATA);
const entries = [];
const problems = [];
const counts = {};
const bytesBy = {};
const startedAt = new Date();

// Write one PNG and its manifest entry. Returns the decoded frame (for strips) or null.
function emit(category, rel, source, src, node, extra = {}) {
  let r;
  try { r = gf.resolve(src, node); } catch (e) { problems.push(`${source}: ${e.message}`); return null; }
  if (!r) { problems.push(`${source}: no pixels (${node._outlink || node._inlink || 'empty canvas'})`); return null; }
  try {
    const d = decodeCanvas(r.buf, r.px);
    const png = encodePng(d.rgba, d.width, d.height);
    const file = join(OUT, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png);
    const ox = node.origin?.x ?? r.node?.origin?.x ?? 0, oy = node.origin?.y ?? r.node?.origin?.y ?? 0;
    const delay = node.delay ?? r.node?.delay;
    const e = { file: rel, category, source, width: d.width, height: d.height, bytes: png.length, originX: ox, originY: oy };
    if (delay != null) e.delay = Number(delay);
    if (category === 'character/skin' || category === 'character/hair' || category === 'character/face' || category === 'item/equip') Object.assign(e, partFields(node, r.node));
    if (r.link) e.canvas = r.link;
    Object.assign(e, extra);
    entries.push(e);
    counts[category] = (counts[category] || 0) + 1;
    bytesBy[category] = (bytesBy[category] || 0) + png.length;
    return { ...d, ox, oy };
  } catch (e) { problems.push(`${source}: ${e.message}`); return null; }
}

function emitStrip(category, rel, source, decoded, delays) {
  const ok = decoded.filter(Boolean);
  if (ok.length < 2) return;
  const s = buildStrip(ok);
  const png = encodePng(s.rgba, s.width, s.height);
  const file = join(OUT, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, png);
  entries.push({ file: rel, category: category + '/strip', source, width: s.width, height: s.height, bytes: png.length, originX: s.originX, originY: s.originY, frames: ok.length, cellWidth: s.cellWidth, delays });
  counts[category + '/strip'] = (counts[category + '/strip'] || 0) + 1;
  bytesBy[category + '/strip'] = (bytesBy[category + '/strip'] || 0) + png.length;
}

// Animation node -> numbered PNGs + strip. Nested numbered groups (hit/0/0..) become sub-animations.
function emitAnim(category, relDir, source, src, tree, node, path) {
  const fr = frames(tree, node, path);
  if (fr.length) {
    const dec = fr.map(f => emit(category, `${relDir}/${f.index}.png`, `${source}/${f.index}`, src, f.node, f.viaUol ? { uol: true } : {}));
    emitStrip(category, `${relDir}_strip.png`, source, dec, fr.map(f => Number(f.node.delay ?? 0)));
    return fr.length;
  }
  let n = 0;
  for (const [k, v] of Object.entries(node || {})) {
    if (v && typeof v === 'object' && !v._type && /^[0-9]+$/.test(k)) n += emitAnim(category, `${relDir}/${safeName(k)}`, `${source}/${k}`, src, tree, v, [...path, k]);
  }
  return n;
}

const relPath = parts => parts.map(safeName).join('/');
const idOf = p => Number(p.replace(/[.]img$/, ''));
log(`start, data dir ${DATA}, output ${OUT}`, true);
// nothing is deleted unless the game files are really there
if (!gf.dataFiles('UI').length) throw new Error(`no game data in ${DATA}`);
if (!ONLY) for (const d of OWNED_DIRS) rmSync(join(OUT, d), { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
mkdirSync(dirname(MANIFEST), { recursive: true });

// ---------- 1. UI ----------
function uiGroup(img, parts) {
  if (img === 'Basic.img' && parts[0] === 'Cursor') return 'ui/cursor';
  if (/^StatusBar/.test(img)) return 'ui/statusbar';
  if (/^(SkillIcon|BuffIcon|QuestIcon|ItemIcon|UIItemAttributeIcon)[.]img$/.test(img)) return 'ui/icons';
  if (parts.some(p => /^(Bt|bt)|[Bb]utton/.test(p)) || img === 'CommonButton.img') return 'ui/buttons';
  if (img === 'UIWindow.img' || parts.some(p => /^backgrnd/i.test(p))) return 'ui/windows';
  return 'ui/other';
}
if (run('ui')) {
  const list = gf.images('UI');
  const step = progress('ui', list.length);
  list.forEach(({ w, path, offset, file }, i) => {
    try {
      const tree = w.parseImage(offset);
      const src = { buf: w.buf, tree };
      walkCanvases(tree, tree, (parts, node, viaUol) => {
        emit(uiGroup(path, parts), `ui/${safeName(path.replace('.img', ''))}/${relPath(parts)}.png`, `${file}/${path}/${parts.join('/')}`, src, node, viaUol ? { uol: true } : {});
      });
    } catch (e) { problems.push(`UI/${path}: ${e.message}`); }
    step(i);
  });
  // Fonts drawn as images.
  for (const { w, path, offset, file } of gf.images('UI/Font')) {
    try {
      const tree = w.parseImage(offset);
      walkCanvases(tree, tree, (parts, node) => emit('ui/font', `ui/Font/${safeName(path.replace('.img', ''))}/${relPath(parts)}.png`, `${file}/${path}/${parts.join('/')}`, { buf: w.buf, tree }, node));
    } catch (e) { problems.push(`UI/Font/${path}: ${e.message}`); }
  }
  // Damage numbers and basic effects (Effect.wz BasicEff.img).
  const be = gf.parse('Effect', 'BasicEff.img');
  if (be) walkCanvases(be.tree, be.tree, (parts, node) => emit(/^No/.test(parts[0]) ? 'ui/damage-numbers' : 'effect/basic', `effect/BasicEff/${relPath(parts)}.png`, `${be.file}/BasicEff.img/${parts.join('/')}`, be, node));
  else problems.push('Effect/BasicEff.img: not found');
  log(`ui done: ${JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([k]) => /^(ui|effect)/.test(k))))}`, true);
  gf.dropCache();
}

// ---------- 2. character look ----------
const character = { skins: [], hair: {}, face: {}, rules: {} };
if (run('character')) {
  const str = gf.parse('String', 'Eqp.img')?.tree;
  const findSection = (n, name) => { if (!n || typeof n !== 'object') return null; if (n[name]) return n[name]; for (const v of Object.values(n)) { const r = v && typeof v === 'object' && !v._type ? findSection(v, name) : null; if (r) return r; } return null; };
  const hairStr = findSection(str, 'Hair') || {}, faceStr = findSection(str, 'Face') || {};
  const POSES = ['stand1', 'stand2', 'walk1', 'walk2'];
  // Skins: body 0000200N, head 0001200N.
  for (const { w, path, offset, file } of gf.images('Character').filter(x => /^000[01]20[0-9]{2}[.]img$/.test(x.path))) {
    const id = idOf(path), part = id >= 12000 ? 'head' : 'body';
    try {
      const tree = w.parseImage(offset);
      const src = { buf: w.buf, tree };
      for (const pose of [...POSES, 'front', 'back']) {
        if (!tree[pose]) continue;
        walkCanvases(tree, tree[pose], (parts, node) => emit('character/skin', `character/skin/${id}/${pose}/${relPath(parts)}.png`, `${file}/${path}/${pose}/${parts.join('/')}`, src, node, { skin: skinColour(id), part }), [pose]);
      }
      character.skins.push({ id, part, colour: skinColour(id), poses: POSES.filter(p => tree[p]).map(p => ({ pose: p, frames: Object.keys(tree[p]).filter(k => /^[0-9]+$/.test(k)).map(k => ({ frame: Number(k), delay: tree[p][k]?.delay ?? null })) })) });
    } catch (e) { problems.push(`Character/${path}: ${e.message}`); }
  }
  log(`skins: ${character.skins.length}`, true);
  gf.dropCache();
  // Hair: default + backDefault for every id.
  {
    const list = gf.images('Character/Hair');
    const step = progress('hair', list.length);
    list.forEach(({ w, path, offset, file }, i) => {
      const id = idOf(path);
      try {
        const tree = w.parseImage(offset);
        const src = { buf: w.buf, tree };
        for (const k of ['default', 'backDefault']) if (tree[k]) walkCanvases(tree, tree[k], (parts, node) => emit('character/hair', `character/hair/${id}/${k}/${relPath(parts)}.png`, `${file}/${path}/${k}/${parts.join('/')}`, src, node), [k]);
        character.hair[id] = { name: hairStr[String(id)]?.name ?? '', colour: hairColour(id), base: hairBase(id) };
      } catch (e) { problems.push(`Hair/${path}: ${e.message}`); }
      step(i);
    });
    gf.dropCache();
  }
  // Face: default for every id; every expression (eyes: blink, hit, smile, ...) for colour-0 faces.
  {
    const list = gf.images('Character/Face');
    const step = progress('face', list.length);
    list.forEach(({ w, path, offset, file }, i) => {
      const id = idOf(path);
      try {
        const tree = w.parseImage(offset);
        const src = { buf: w.buf, tree };
        const keys = faceColour(id) === 0 ? Object.keys(tree).filter(k => k !== 'info') : ['default'];
        for (const k of keys) if (tree[k] && typeof tree[k] === 'object') walkCanvases(tree, tree[k], (parts, node) => emit(k === 'default' ? 'character/face' : 'character/face-expression', `character/face/${id}/${safeName(k)}/${relPath(parts)}.png`, `${file}/${path}/${k}/${parts.join('/')}`, src, node), [k]);
        character.face[id] = { name: faceStr[String(id)]?.name ?? '', colour: faceColour(id), base: faceBase(id), expressions: Object.keys(tree).filter(k => k !== 'info' && k !== 'default') };
      } catch (e) { problems.push(`Face/${path}: ${e.message}`); }
      step(i);
    });
    gf.dropCache();
  }
  // the layer order (front first) and which slot codes each layer belongs to
  const zmap = gf.parse('Base', 'zmap.img')?.tree, smap = gf.parse('Base', 'smap.img')?.tree;
  if (zmap && smap) {
    character.zmap = Object.keys(zmap);
    character.smap = Object.fromEntries(Object.entries(smap).filter(([, v]) => typeof v === 'string'));
  } else problems.push('Base: zmap.img or smap.img not found');
  character.rules = {
    hair: 'colour = id % 10; base style = id - colour (e.g. 30000..30007 are one style in 8 colours)',
    face: 'colour = floor(id / 100) % 10; base face = id - colour * 100 (e.g. 20000, 20100 ... 20800)',
    skin: 'body image 0000200N and head image 0001200N; N = skin colour index',
    eyes: 'eyes are part of the face sprite; face expressions (blink, hit, smile, ...) are extracted for colour-0 faces',
    names: 'hair and face names from String/Eqp.img; the files hold no skin or colour names',
  };
  log(`character: hair ${Object.keys(character.hair).length}, face ${Object.keys(character.face).length}`, true);
}

// ---------- 3. item extras ----------
if (run('items')) {
  const SKIP = new Set(['Face', 'Hair', 'Afterimage', '_Canvas']);
  const slots = readdirSync(join(DATA, 'Character'), { withFileTypes: true }).filter(d => d.isDirectory() && !SKIP.has(d.name)).map(d => d.name);
  const iconRaw = (tree, src, base, info, id, source) => {
    let n = info?.iconRaw;
    if (n?._type === 'UOL') n = resolveUol(tree, base, n.path);
    if (n?._type === 'Canvas') emit('item/iconRaw', `items/iconRaw/${id}.png`, source, src, n);
  };
  for (const slot of slots) {
    const list = gf.images(`Character/${slot}`);
    const step = progress(`equip ${slot}`, list.length);
    list.forEach(({ w, path, offset, file }, i) => {
      const id = idOf(path);
      if (!Number.isFinite(id) || id < 1000000) return step(i);
      try {
        const tree = w.parseImage(offset);
        const src = { buf: w.buf, tree };
        iconRaw(tree, src, ['info'], tree.info, id, `${file}/${path}/info/iconRaw`);
        // Both standing poses (frame 0), else the pose-less "default" look. A cash weapon has one such set per weapon type.
        const subs = [[], ...Object.keys(tree).filter(k => /^[0-9]+$/.test(k)).map(k => [k])];
        const info = { slot, islot: String(tree.info?.islot ?? ''), vslot: String(tree.info?.vslot ?? '') };
        if (tree.info?.stand) info.stand = Number(tree.info.stand);
        for (const sub of subs) {
          const look = sub.length ? tree[sub[0]] : tree;
          let poses = ['stand1', 'stand2'].filter(p => look?.[p]?.['0']).map(p => [p, '0']);
          if (!poses.length && look?.default) poses = [['default']];
          for (const pose of poses) {
            const base = [...sub, ...pose];
            const node = base.reduce((n, k) => n?.[k], tree);
            const put = (parts, n) => emit('item/equip', `items/equip/${id}/${relPath(parts)}.png`, `${file}/${path}/${parts.join('/')}`, src, n, info);
            // "default" can itself be the picture
            if (node?._type === 'Canvas') put([...base, 'default'], node);
            else walkCanvases(tree, node, put, base);
          }
        }
      } catch (e) { problems.push(`Character/${slot}/${path}: ${e.message}`); }
      step(i);
    });
    gf.dropCache();
  }
  for (const folder of ['Consume', 'Etc', 'Install', 'Cash', 'Pet', 'Special']) {
    for (const { w, path, offset, file } of gf.images(`Item/${folder}`)) {
      try {
        const tree = w.parseImage(offset);
        const src = { buf: w.buf, tree };
        if (folder === 'Pet') { iconRaw(tree, src, ['info'], tree.info, idOf(path), `${file}/${path}/info/iconRaw`); continue; }
        for (const [k, v] of Object.entries(tree)) {
          if (!/^[0-9]+$/.test(k) || !v) continue;
          const info = folder === 'Special' ? v : v.info;
          iconRaw(tree, src, folder === 'Special' ? [k] : [k, 'info'], info, Number(k), `${file}/${path}/${k}/${folder === 'Special' ? '' : 'info/'}iconRaw`);
        }
      } catch (e) { problems.push(`Item/${folder}/${path}: ${e.message}`); }
    }
    gf.dropCache();
  }
  log(`items: iconRaw ${counts['item/iconRaw'] || 0}, equip parts ${counts['item/equip'] || 0}`, true);
}

// ---------- 4. mobs, npcs, skills ----------
const packDir = join(DATA, 'Packs');
const packs = existsSync(packDir) ? readdirSync(packDir).filter(f => f.endsWith('.ms')) : [];
function msEntries(prefix) {
  const out = [];
  for (const f of packs.filter(p => p.toLowerCase().startsWith(prefix))) {
    try { const ms = new MsFile(join(packDir, f)); gf.filesRead.add('Packs/' + f); for (const e of ms.entries) out.push({ ms, e, f }); } catch (e) { problems.push(`Packs/${f}: ${e.message}`); }
  }
  return out;
}
const mobLinks = {}, npcLinks = {};
if (run('mobs')) {
  const MOB_ANIM = /^(stand|move|fly|hit[0-9]*|die[0-9]*)$/;
  const list = msEntries('mob_');
  const step = progress('mobs', list.length);
  list.forEach(({ ms, e, f }, i) => {
    const m = e.name.match(/([0-9]+)[.]img$/);
    if (!m) return step(i);
    const id = Number(m[1]);
    try {
      const buf = ms.read(e);
      const tree = parseImgBuffer(buf, 0);
      const src = { buf, tree };
      if (tree.info?.link) mobLinks[id] = Number(tree.info.link);
      let first = null;
      for (const [k, v] of Object.entries(tree)) {
        if (!MOB_ANIM.test(k) || !v || typeof v !== 'object') continue;
        emitAnim('mob', `mobs/${id}/${k}`, `Packs/${f}/${e.name}/${k}`, src, tree, v, [k]);
        if (!first || k === 'stand') first = { k, node: frames(tree, v, [k])[0] };
      }
      if (first?.node) emit('mob/icon', `mobs/${id}/icon.png`, `Packs/${f}/${e.name}/${first.k}/${first.node.index}`, src, first.node.node);
    } catch (err) { problems.push(`mob ${e.name}: ${err.message}`); }
    step(i);
  });
  log(`mobs: frames ${counts.mob || 0}, icons ${counts['mob/icon'] || 0}, links ${Object.keys(mobLinks).length}`, true);
  gf.dropCache();
}
if (run('npcs')) {
  const list = gf.images('Npc');
  const step = progress('npcs', list.length);
  list.forEach(({ w, path, offset, file }, i) => {
    const id = idOf(path);
    try {
      const tree = w.parseImage(offset);
      const src = { buf: w.buf, tree };
      if (tree.info?.link) npcLinks[id] = Number(tree.info.link);
      if (tree.stand) {
        emitAnim('npc', `npcs/${id}/stand`, `${file}/${path}/stand`, src, tree, tree.stand, ['stand']);
        const f0 = frames(tree, tree.stand, ['stand'])[0];
        if (f0) emit('npc/icon', `npcs/${id}/icon.png`, `${file}/${path}/stand/${f0.index}`, src, f0.node);
      }
    } catch (e) { problems.push(`Npc/${path}: ${e.message}`); }
    step(i);
  });
  log(`npcs: frames ${counts.npc || 0}, icons ${counts['npc/icon'] || 0}`, true);
  gf.dropCache();
}
if (run('skills')) {
  const EFFECT = /^(effect[0-9]*|affected[0-9]*|prepare|keydown|keydownend|hit|ball|special|mob|tile)$/;
  const list = msEntries('skill_');
  const step = progress('skills', list.length);
  list.forEach(({ ms, e, f }, i) => {
    try {
      const buf = ms.read(e);
      const tree = parseImgBuffer(buf, 0);
      const src = { buf, tree };
      for (const [sid, s] of Object.entries(tree.skill || {})) {
        if (!s || typeof s !== 'object') continue;
        const base = `Packs/${f}/${e.name}/skill/${sid}`;
        for (const k of ['icon', 'iconMouseOver', 'iconDisabled']) if (s[k]?._type === 'Canvas') emit('skill/icon', `skills/${sid}/${k}.png`, `${base}/${k}`, src, s[k]);
        for (const [k, v] of Object.entries(s)) if (EFFECT.test(k) && v && typeof v === 'object' && !v._type) emitAnim('skill/effect', `skills/${sid}/${k}`, `${base}/${k}`, src, tree, v, ['skill', sid, k]);
      }
      // Job book icons (Skill/<job>.img info/icon).
      if (tree.info?.icon?._type === 'Canvas') emit('skill/book', `skills/book/${e.name.match(/([0-9]+)[.]img$/)?.[1] ?? safeName(e.name)}.png`, `Packs/${f}/${e.name}/info/icon`, src, tree.info.icon);
    } catch (err) { problems.push(`skill ${e.name}: ${err.message}`); }
    step(i);
  });
  log(`skills: icons ${counts['skill/icon'] || 0}, effect frames ${counts['skill/effect'] || 0}`, true);
  gf.dropCache();
}

// The linked picture is copied under the id that asks for it, so every page finds it at its own address.
for (const [phase, dir, links] of [['mobs', 'mob', mobLinks], ['npcs', 'npc', npcLinks]]) {
  if (!run(phase)) continue;
  const icons = new Map(entries.filter(x => x.category === `${dir}/icon`).map(x => [x.file, x]));
  const pairs = linkedPictures(links, id => icons.has(`${phase}/${id}/icon.png`));
  for (const [id, from] of pairs) {
    const file = `${phase}/${id}/icon.png`;
    mkdirSync(dirname(join(OUT, file)), { recursive: true });
    copyFileSync(join(OUT, `${phase}/${from}/icon.png`), join(OUT, file));
    const e = { ...icons.get(`${phase}/${from}/icon.png`), file, linkedFrom: from };
    entries.push(e);
    counts[e.category] += 1;
    bytesBy[e.category] += e.bytes;
  }
  log(`${phase}: ${pairs.length} pictures taken over through info/link`, true);
}

// ---------- 5. map sample ----------
const mapReport = {};
if (run('map')) {
  const mh = gf.parse('Map', 'MapHelper.img');
  if (mh?.tree.mark) walkCanvases(mh.tree, mh.tree.mark, (parts, node) => emit('map/mark', `map/marks/${relPath(parts)}.png`, `${mh.file}/MapHelper.img/mark/${parts.join('/')}`, mh, node), ['mark']);
  else problems.push('Map/MapHelper.img: mark not found');
  let mini = 0;
  const mapDirs = readdirSync(join(DATA, 'Map/Map'), { withFileTypes: true }).filter(d => d.isDirectory() && /^Map[0-9]$/.test(d.name));
  let totalMini = 0;
  for (const d of mapDirs) for (const { w, path, offset, file } of gf.images(`Map/Map/${d.name}`)) {
    try {
      const tree = w.parseImage(offset);
      const c = tree.miniMap?.canvas;
      if (c?._type !== 'Canvas') continue;
      totalMini++;
      if (mini >= MINIMAP_SAMPLE) continue;
      if (emit('map/minimap', `map/minimap/${idOf(path)}.png`, `${file}/${path}/miniMap/canvas`, { buf: w.buf, tree }, c, { mapId: idOf(path), centerX: tree.miniMap.centerX, centerY: tree.miniMap.centerY, mag: tree.miniMap.mag })) mini++;
    } catch (e) { problems.push(`Map/${path}: ${e.message}`); }
  }
  gf.dropCache();
  // World map images are small: extract them all.
  for (const { w, path, offset, file } of gf.images('Map/WorldMap')) {
    try {
      const tree = w.parseImage(offset);
      walkCanvases(tree, tree, (parts, node) => emit('map/worldmap', `map/worldmap/${safeName(path.replace('.img', ''))}/${relPath(parts)}.png`, `${file}/${path}/${parts.join('/')}`, { buf: w.buf, tree }, node));
    } catch (e) { problems.push(`Map/WorldMap/${path}: ${e.message}`); }
  }
  // Backgrounds, objects and tiles: size report only.
  for (const dir of ['Map/Back', 'Map/Obj', 'Map/Tile']) {
    const files = [...gf.dataFiles(dir), ...gf.dataFiles(dir + '/_Canvas')];
    mapReport[dir] = { images: gf.images(dir).length, fileBytes: files.reduce((s, f) => s + statSync(join(DATA, f)).size, 0), files, extracted: false };
  }
  mapReport.minimaps = { withMinimap: totalMini, extracted: mini };
  gf.dropCache();
  log(`map: marks ${counts['map/mark'] || 0}, minimaps ${mini}/${totalMini}, worldmap ${counts['map/worldmap'] || 0}`, true);
}

// ---------- manifest ----------
const finishedAt = new Date();
const totalBytes = Object.values(bytesBy).reduce((a, b) => a + b, 0);
const byCategory = Object.fromEntries(Object.keys(counts).sort().map(k => [k, { files: counts[k], bytes: bytesBy[k] }]));
const head = {
  generated: finishedAt.toISOString(),
  startedAt: startedAt.toISOString(),
  clientVersion: gf.version,
  method: {
    script: 'hub/tools/wz/extract-sprites.mjs',
    readers: ['wz-reader.mjs (PKG1 .wz, zero IV, version detected from the header check byte)', 'ms-file.mjs (Data/Packs/*.ms, SNOW 2.0 / ChaCha20)', 'image.mjs (canvas inflate + pixel decode + PNG encode)', 'sprites-lib.mjs (_inlink / _outlink / UOL resolution)'],
    dataDir: DATA,
    filesRead: [...gf.filesRead].sort(),
    output: 'hub/data/sprites/<file>',
  },
  totals: { files: entries.length, bytes: totalBytes },
  byCategory,
  character,
  mobLinks, npcLinks,
  mapReport,
  problems,
};
// A --only run keeps the previous manifest's entries for the other phases.
let previous = null;
try { previous = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch { /* first run */ }
const { entries: allEntries, ...top } = mergeManifest(previous, { ...head, entries }, ONLY);
// Entries one per line keeps the file diffable and small.
const json = JSON.stringify(top, null, 1).replace(/\n}$/, ',\n "entries": [\n' + allEntries.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n ]\n}');
writeFileSync(MANIFEST, json);
log(`done: ${entries.length} files, ${(totalBytes / 1048576).toFixed(1)} MB, problems ${problems.length}`, true);
