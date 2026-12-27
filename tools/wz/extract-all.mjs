// Extract all game data from MapleStory Classic files (read-only) into hub/data/game/*.json
// and item icons into hub/data/icons/game/<id>.png.
// Usage: node extract-all.mjs [gameDataDir] [--no-icons]
import { mkdirSync, writeFileSync, appendFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WzFile, parseImgBuffer } from './wz-reader.mjs';
import { MsFile } from './ms-file.mjs';
import { canvasToPng } from './image.mjs';
import { statRange, scrollTarget, parseElemAttr, clean, scalars, lifeEntry, lookRecords, lookPools } from './game-rules.mjs';
import { extractAreas } from './extract-areas.mjs';
import { fingerprint } from '../../lib/game-watch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const DATA = (args.find(a => !a.startsWith('--')) || 'C:/Nexon/Library/maplestorycw/appdata/Data').replace(/[/]$/, '');
const ICONS = !args.includes('--no-icons');
const OUT = join(here, '../../data/game');
const ICON_DIR = join(here, '../../data/icons/game');
const LOG = fileURLToPath(new URL('../../../../../data/logs/wz-extract.log', import.meta.url));

mkdirSync(dirname(LOG), { recursive: true });
mkdirSync(OUT, { recursive: true });
const log = msg => {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  appendFileSync(LOG, line + '\n');
};
// Logs "phase: 10% (n/total)" at every 10% step.
function progress(phase, total) {
  let last = -1;
  return i => {
    const pct = total ? Math.floor(((i + 1) * 100) / total / 10) * 10 : 100;
    if (pct !== last) { last = pct; log(`${phase}: ${pct}% (${i + 1}/${total})`); }
  };
}

const problems = [];
const filesRead = new Set();
const wzCache = new Map();
let versionUsed = null;
function wz(rel) {
  if (!wzCache.has(rel)) {
    const w = new WzFile(join(DATA, rel));
    versionUsed = w.detectVersion();
    /** @type {any} */ (w).index = new Map(w.listImages().map(i => [i.path, i.offset]));
    wzCache.set(rel, w);
    filesRead.add(rel);
  }
  return wzCache.get(rel);
}
// Every X_NNN.wz data file in a folder.
const dataFiles = dir => existsSync(join(DATA, dir))
  ? readdirSync(join(DATA, dir)).filter(f => /_[0-9]{3}[.]wz$/.test(f)).map(f => `${dir}/${f}`) : [];
function images(dir) {
  const out = [];
  for (const f of dataFiles(dir)) { const w = wz(f); for (const [path, offset] of w.index) out.push({ w, path, offset }); }
  return out;
}
function parse(dir, img) {
  for (const f of dataFiles(dir)) { const w = wz(f); if (w.index.has(img)) return { w, tree: w.parseImage(w.index.get(img)) }; }
  return null;
}
const write = (name, data) => { writeFileSync(join(OUT, name), JSON.stringify(data, null, 1)); log(`wrote ${name}`); };
const writeCompact = (name, data) => { writeFileSync(join(OUT, name), JSON.stringify(data)); log(`wrote ${name}`); };

// ---------- strings ----------
log(`start, data dir ${DATA}`);
const strTree = {};
for (const { w, path, offset } of images('String')) {
  try { strTree[path.replace('.img', '')] = w.parseImage(offset); } catch (e) { problems.push(`String/${path}: ${e.message}`); }
}
function collectNames(node, out) {
  for (const [k, v] of Object.entries(node || {})) {
    if (!v || typeof v !== 'object') continue;
    if (/^[0-9]+$/.test(k) && ('name' in v || 'desc' in v)) out.set(Number(k), v);
    else collectNames(v, out);
  }
  return out;
}
const itemNames = {};
for (const k of ['Eqp', 'Consume', 'Etc', 'Ins', 'Cash', 'Pet']) itemNames[k] = collectNames(strTree[k], new Map());
log(`strings: ${Object.entries(itemNames).map(([k, v]) => k + ' ' + v.size).join(', ')}`);

// ---------- items ----------
const REQ = { reqLevel: 'level', reqJob: 'job', reqSTR: 'str', reqDEX: 'dex', reqINT: 'int', reqLUK: 'luk', reqPOP: 'fame' };
const TOP = new Set(['price', 'slotMax', 'tradeBlock', 'only', 'quest', 'timeLimited', 'notSale', 'accountSharable', 'tuc', 'setItemID', 'unitPrice']);
const genderOf = id => { const g = Math.floor(id / 1000) % 10; return g === 0 ? 'male' : g === 1 ? 'female' : 'any'; };
const iconRefs = new Map(); // id -> canvas node (with _outlink or inline _px) + owner file

// Resolve a UOL link: path is relative to the folder that holds the link node.
function resolveUol(tree, base, path) {
  const parts = [...base];
  for (const p of path.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
  let n = tree;
  for (const p of parts) n = n?.[p];
  return n;
}

function buildItem(id, kind, slot, info, names, owner, tree = null, base = []) {
  const s = scalars(info);
  const nm = names?.get(id) || {};
  const item = { id, name: nm.name ?? '', desc: nm.desc ?? '', kind };
  if (slot) item.slot = slot;
  const req = { level: 0, job: 0, str: 0, dex: 0, int: 0, luk: 0, fame: 0 };
  const stats = {}, other = {};
  for (const [k, v] of Object.entries(s)) {
    if (k in REQ) req[REQ[k]] = v;
    else if (TOP.has(k)) item[k === 'tuc' ? 'slots' : k] = v;
    else if (k === 'cash') continue;
    else if (/^inc/.test(k)) stats[k] = v;
    else other[k] = v;
  }
  for (const k of ['islot', 'vslot']) if (typeof info?.[k] === 'string') item[k] = info[k];
  item.cash = !!s.cash || kind === 'Cash' || kind === 'Pet';
  if (kind === 'Eqp') item.gender = genderOf(id);
  item.req = req;
  item.stats = stats;
  if (kind === 'Eqp' && !item.cash) {
    item.statRange = {};
    for (const [k, v] of Object.entries(stats)) item.statRange[k] = statRange(v);
  }
  if (Object.keys(other).length) item.info = other;
  let icon = info?.icon || info?.iconRaw;
  if (icon?._type === 'UOL' && tree) icon = resolveUol(tree, base, icon.path);
  if (icon && icon._type === 'Canvas') iconRefs.set(id, { icon, owner });
  return item;
}

const items = [];
const SKIP_CHAR = new Set(['Face', 'Hair', 'Afterimage', '_Canvas']);
const charDirs = readdirSync(join(DATA, 'Character'), { withFileTypes: true }).filter(d => d.isDirectory() && !SKIP_CHAR.has(d.name)).map(d => d.name);
for (const slot of charDirs) {
  const list = images(`Character/${slot}`);
  let n = 0;
  for (const { w, path, offset } of list) {
    const id = Number(path.replace('.img', ''));
    if (!Number.isFinite(id) || id < 1000000) continue;
    try { const t = w.parseImage(offset); items.push(buildItem(id, 'Eqp', slot, t.info, itemNames.Eqp, w, t, ['info'])); n++; } catch (e) { problems.push(`Character/${slot}/${path}: ${e.message}`); }
  }
  log(`items Character/${slot}: ${n}`);
}
const BUNDLES = [['Consume', 'Consume'], ['Etc', 'Etc'], ['Install', 'Ins'], ['Cash', 'Cash'], ['Pet', 'Pet'], ['Special', 'Special']];
for (const [folder, kind] of BUNDLES) {
  let n = 0;
  for (const { w, path, offset } of images(`Item/${folder}`)) {
    try {
      const t = w.parseImage(offset);
      if (kind === 'Pet') { items.push(buildItem(Number(path.replace('.img', '')), kind, null, t.info, itemNames.Pet, w, t, ['info'])); n++; continue; }
      for (const [k, v] of Object.entries(t)) {
        if (!/^[0-9]+$/.test(k)) continue;
        // Special items keep name/icon directly under the id node.
        const info = kind === 'Special' ? { ...v, ...(v.info || {}) } : v?.info;
        const names = kind === 'Special' ? new Map([[Number(k), { name: v.name ?? '', desc: v.desc ?? '' }]]) : itemNames[kind];
        const it = buildItem(Number(k), kind, null, info, names, w, t, kind === 'Special' ? [k] : [k, 'info']);
        if (v?.spec) it.spec = scalars(v.spec);
        if (v?.req) it.reqItems = clean(v.req);
        items.push(it); n++;
      }
    } catch (e) { problems.push(`Item/${folder}/${path}: ${e.message}`); }
  }
  log(`items Item/${folder}: ${n}`);
}
items.sort((a, b) => a.id - b.id);
const missingNames = items.filter(i => !i.name);
const byKindMissing = {};
for (const i of missingNames) byKindMissing[i.kind] = (byKindMissing[i.kind] || 0) + 1;
write('items.json', items);

// ---------- looks (hair, face, skin) ----------
{
  const ids = dir => images(dir).map(i => Number(i.path.replace('.img', ''))).filter(Number.isFinite);
  const names = strTree.Eqp?.ClassicWorld || {};
  const etc = n => { try { const r = parse('Etc', n + '.img'); return r ? clean(r.tree) : null; } catch (e) { problems.push(`Etc/${n}.img: ${e.message}`); return null; } };
  writeCompact('looks.json', {
    hair: lookRecords('hair', ids('Character/Hair'), names.Hair),
    face: lookRecords('face', ids('Character/Face'), names.Face),
    skin: lookRecords('skin', Object.keys(names.Skin || {}).map(Number), names.Skin),
    pools: lookPools(etc('MakeCharInfo'), etc('BeautyPreview')),
  });
}

// ---------- scrolls ----------
const SCROLL_SKIP = new Set(['price', 'slotMax', 'tradeBlock', 'notSale', 'quest', 'only']);
const scrolls = items.filter(i => Math.floor(i.id / 10000) === 204).map(i => {
  const t = scrollTarget(i.id);
  const extra = {};
  for (const [k, v] of Object.entries(i.info || {})) if (!SCROLL_SKIP.has(k) && k !== 'success' && k !== 'cursed') extra[k] = v;
  return {
    id: i.id, name: i.name, desc: i.desc,
    success: i.info?.success ?? null,
    destroy: i.info?.cursed ?? 0,
    stats: i.stats,
    target: t,
    price: i.price ?? null,
    other: extra,
  };
});
write('scrolls.json', scrolls);

// ---------- icons ----------
const canvasDirIndex = new Map();
function resolveOutlink(link) {
  const m = link.match(/^(.*?)[/]([^/]+[.]img)[/](.*)$/);
  if (!m) return null;
  const [, dir, img, sub] = m;
  const key = dir + '|' + img;
  if (!canvasDirIndex.has(key)) {
    const r = parse(dir, img);
    canvasDirIndex.set(key, r);
  }
  const r = canvasDirIndex.get(key);
  if (!r) return null;
  let n = r.tree;
  for (const p of sub.split('/')) n = n?.[p];
  return n?._px ? { buf: r.w.buf, px: n._px } : null;
}
let iconCount = 0;
const iconFail = [];
if (ICONS) {
  mkdirSync(ICON_DIR, { recursive: true });
  const ids = [...iconRefs.keys()];
  const step = progress('icons', ids.length);
  ids.forEach((id, i) => {
    const { icon, owner } = iconRefs.get(id);
    try {
      let src = icon._outlink ? resolveOutlink(icon._outlink) : null;
      if (!src && icon._px && icon._px.width > 1) src = { buf: owner.buf, px: icon._px };
      if (!src) throw new Error('no pixels for ' + (icon._outlink || 'inline canvas'));
      writeFileSync(join(ICON_DIR, `${id}.png`), canvasToPng(src.buf, src.px));
      iconCount++;
    } catch (e) { iconFail.push(`${id}: ${e.message}`); }
    step(i);
  });
  canvasDirIndex.clear();
}

// ---------- maps (needed by mobs and npcs) ----------
const mapNames = new Map();
for (const [region, list] of Object.entries(strTree.Map || {})) {
  for (const [id, v] of Object.entries(list || {})) if (v && typeof v === 'object') mapNames.set(Number(id), { region, street: v.streetName ?? '', name: v.mapName ?? '', desc: v.mapDesc ?? '' });
}
const maps = [], life = {};   // life: spawn positions per map, in its own file so maps.json stays as it was
const mobMaps = new Map(), npcMaps = new Map();
const addTo = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
const mapDirs = readdirSync(join(DATA, 'Map/Map'), { withFileTypes: true }).filter(d => d.isDirectory() && /^Map[0-9]$/.test(d.name));
const mapImgs = mapDirs.flatMap(d => images(`Map/Map/${d.name}`));
{
  const step = progress('maps', mapImgs.length);
  mapImgs.forEach(({ w, path, offset }, i) => {
    const id = Number(path.replace('.img', ''));
    try {
      const t = w.parseImage(offset);
      const nm = mapNames.get(id) || {};
      const mobs = {}, npcs = {};
      for (const l of Object.values(t.life || {})) {
        if (!l || typeof l !== 'object') continue;
        const lid = Number(l.id);
        const at = lifeEntry(l);
        if (at) ((life[id] ??= { mobs: [], npcs: [] })[l.type === 'm' ? 'mobs' : 'npcs']).push(at);
        if (l.type === 'm') { mobs[lid] = (mobs[lid] || 0) + 1; addTo(mobMaps, lid, id); }
        else if (l.type === 'n') { npcs[lid] = (npcs[lid] || 0) + 1; addTo(npcMaps, lid, id); }
      }
      const portals = Object.values(t.portal || {}).filter(p => p && typeof p === 'object').map(p => ({ name: p.pn, type: p.pt, x: p.x, y: p.y, toMap: p.tm, toName: p.tn, ...(p.script ? { script: p.script } : {}) }));
      maps.push({
        id, name: nm.name ?? '', street: nm.street ?? '', region: nm.region ?? '', desc: nm.desc ?? '',
        info: scalars(t.info), bgm: t.info?.bgm ?? '', mapMark: t.info?.mapMark ?? '',
        mobs: Object.entries(mobs).map(([m, c]) => ({ id: Number(m), count: c })),
        npcs: Object.keys(npcs).map(Number),
        portals,
        reactors: Object.values(t.reactor || {}).filter(r => r && typeof r === 'object').map(r => Number(r.id)),
      });
    } catch (e) { problems.push(`Map/${path}: ${e.message}`); }
    step(i);
  });
}
maps.sort((a, b) => a.id - b.id);
write('maps.json', maps);
writeCompact('life.json', life);

// ---------- mobs (Packs/Mob_*.ms) ----------
const mobNames = collectNames(strTree.Mob, new Map());
const mobLocation = parse('Etc', 'MobLocation.img')?.tree || {};
const mobs = [];
const packDir = join(DATA, 'Packs');
const packs = existsSync(packDir) ? readdirSync(packDir).filter(f => f.endsWith('.ms')) : [];
function msEntries(prefix) {
  const out = [];
  for (const f of packs.filter(p => p.toLowerCase().startsWith(prefix))) {
    try {
      const ms = new MsFile(join(packDir, f));
      filesRead.add('Packs/' + f);
      for (const e of ms.entries) out.push({ ms, e });
    } catch (e) { problems.push(`Packs/${f}: ${e.message}`); }
  }
  return out;
}
{
  const list = msEntries('mob_');
  const step = progress('mobs', list.length);
  list.forEach(({ ms, e }, i) => {
    const m = e.name.match(/([0-9]+)[.]img$/);
    if (!m) return step(i);
    const id = Number(m[1]);
    try {
      const t = parseImgBuffer(ms.read(e), 0);
      const inf = scalars(t.info);
      const loc = mobLocation[String(id)];
      mobs.push({
        id, name: mobNames.get(id)?.name ?? '',
        level: inf.level ?? 0, hp: inf.maxHP ?? 0, mp: inf.maxMP ?? 0, exp: inf.exp ?? 0,
        pad: inf.PADamage ?? 0, mad: inf.MADamage ?? 0, pdd: inf.PDDamage ?? 0, mdd: inf.MDDamage ?? 0,
        acc: inf.acc ?? 0, eva: inf.eva ?? 0, speed: inf.speed ?? 0,
        elements: parseElemAttr(t.info?.elemAttr), elemAttr: t.info?.elemAttr ?? '',
        boss: !!inf.boss, undead: !!inf.undead,
        maps: [...(mobMaps.get(id) || [])].sort((a, b) => a - b),
        locationHints: loc ? Object.values(loc).filter(v => typeof v === 'number') : [],
        skills: clean(t.info?.skill) ?? null,
        info: inf,
        drops: null,
      });
    } catch (err) { problems.push(`mob ${e.name}: ${err.message}`); }
    step(i);
  });
}
mobs.sort((a, b) => a.id - b.id);
write('mobs.json', mobs);

// ---------- npcs ----------
const npcStr = new Map();
for (const [k, v] of Object.entries(strTree.Npc || {})) if (/^[0-9]+$/.test(k) && v && typeof v === 'object') npcStr.set(Number(k), v);
const npcs = [];
const seenNpc = new Set();
for (const { w, path, offset } of images('Npc')) {
  const id = Number(path.replace('.img', ''));
  if (!Number.isFinite(id)) continue;
  try {
    const t = w.parseImage(offset);
    const s = npcStr.get(id) || {};
    const lines = {};
    for (const [k, v] of Object.entries(s)) if (typeof v === 'string' && !['name', 'func'].includes(k)) lines[k] = v;
    npcs.push({ id, name: s.name ?? '', func: s.func ?? '', lines, info: clean(t.info) ?? {}, maps: [...(npcMaps.get(id) || [])].sort((a, b) => a - b) });
    seenNpc.add(id);
  } catch (e) { problems.push(`Npc/${path}: ${e.message}`); }
}
// NPCs named in String but without an Npc image.
for (const [id, s] of npcStr) if (!seenNpc.has(id)) npcs.push({ id, name: s.name ?? '', func: s.func ?? '', lines: {}, info: {}, maps: [...(npcMaps.get(id) || [])], noImage: true });
npcs.sort((a, b) => a.id - b.id);
write('npcs.json', npcs);

// ---------- quests ----------
const quests = [];
{
  const list = images('Quest/QuestData');
  const step = progress('quests', list.length);
  list.forEach(({ w, path, offset }, i) => {
    const id = Number(path.replace('.img', ''));
    try {
      const t = w.parseImage(offset);
      const qi = t.QuestInfo || {};
      const phase = (node, k) => clean(node?.[k]) ?? {};
      const start = phase(t.Check, '0'), end = phase(t.Check, '1');
      const reward = phase(t.Act, '1');
      const toList = o => Object.values(o || {}).filter(x => x && typeof x === 'object');
      quests.push({
        id, name: qi.name ?? '', parent: qi.parent ?? '', area: qi.area ?? null,
        summary: [qi['0'], qi['1'], qi['2']].filter(Boolean),
        startNpc: start.npc ?? null, endNpc: end.npc ?? null,
        requirements: { start, end },
        rewards: {
          exp: reward.exp ?? 0, meso: reward.money ?? 0, fame: reward.pop ?? 0,
          items: toList(reward.item), skills: toList(reward.skill), nextQuest: reward.nextQuest ?? null, all: reward,
        },
        startActions: phase(t.Act, '0'),
        info: Object.fromEntries(Object.entries(qi).filter(([k, v]) => typeof v !== 'object' && !/^[0-9]$/.test(k))),
        say: clean(t.Say) ?? {},
      });
    } catch (e) { problems.push(`Quest/${path}: ${e.message}`); }
    step(i);
  });
}
quests.sort((a, b) => a.id - b.id);
write('quests.json', quests);

// ---------- skills (Packs/Skill_*.ms) ----------
const skillStr = strTree.Skill || {};
const skills = [];
{
  const list = msEntries('skill_');
  const step = progress('skills', list.length);
  list.forEach(({ ms, e }, i) => {
    const m = e.name.match(/([0-9]+)[.]img$/);
    if (!m) return step(i);
    try {
      const t = parseImgBuffer(ms.read(e), 0);
      const job = Number(m[1]);
      for (const [sid, s] of Object.entries(t.skill || {})) {
        const st = skillStr[sid] || {};
        const levels = {};
        for (const [lv, node] of Object.entries(s.level || {})) {
          const c = scalars(node);
          for (const [k, v] of Object.entries(node || {})) if (typeof v === 'string') c[k] = v;
          for (const k of ['lt', 'rb']) if (node?.[k]?._type === 'Vector') c[k] = { x: node[k].x, y: node[k].y };
          levels[lv] = c;
        }
        const common = clean(s.common);
        const hs = {};
        for (const [k, v] of Object.entries(st)) if (/^h[0-9]*$/.test(k)) hs[k] = v;
        skills.push({
          id: Number(sid), job, jobBook: skillStr[m[1]]?.bookName ?? '',
          name: st.name ?? '', desc: st.desc ?? '', levelDesc: hs,
          maxLevel: Object.keys(levels).length || (common?.maxLevel ?? 0),
          info: clean(s.info) ?? {}, req: clean(s.req) ?? {}, common: common ?? null,
          levels,
        });
      }
    } catch (err) { problems.push(`skill ${e.name}: ${err.message}`); }
    step(i);
  });
}
skills.sort((a, b) => a.id - b.id);
write('skills.json', skills);

// ---------- weapon reach and skill hit areas ----------
log(`areas: ${JSON.stringify(extractAreas(DATA, OUT, problems))}`);

// ---------- extras ----------
const extras = {};
const EXTRA = [['Etc', ['CraftRecipe', 'MobLocation', 'MonConstant', 'MakeCharInfo', 'CashPackage', 'SetItemInfo', 'ItemMake', 'StatCalibration', 'FieldStat', 'Curse', 'Commodity']],
  ['Quest', ['QuestExpByLevel', 'ChangeableQExpTable', 'QuestCategory', 'PQuest', 'RecurringQuestGroup', 'Exclusive', 'QuestDestination', 'QuestPerformByDay']],
  ['Map/Map', ['AreaCode', 'Graph']]];
for (const [dir, names] of EXTRA) for (const n of names) {
  try {
    const r = parse(dir, n + '.img');
    const c = r ? clean(r.tree) : null;
    if (c && Object.keys(c).length) extras[`${dir}/${n}`] = c;
    else problems.push(`${dir}/${n}.img: empty or missing in this client`);
  } catch (e) { problems.push(`${dir}/${n}.img: ${e.message}`); }
}
extras.jobBooks = Object.fromEntries(Object.entries(skillStr).filter(([, v]) => v?.bookName).map(([k, v]) => [k, v.bookName]));
write('extras.json', extras);

// ---------- summary ----------
const counts = { items: items.length, scrolls: scrolls.length, icons: iconCount, mobs: mobs.length, npcs: npcs.length, quests: quests.length, skills: skills.length, maps: maps.length, extras: Object.keys(extras).length };
const itemKinds = {};
for (const it of items) itemKinds[it.kind] = (itemKinds[it.kind] || 0) + 1;
const check = { 1002002: 'Red Skullcap', 1002017: 'Metal Koif', 1007100: 'Fine Black Hanbok Hat', 1050035: 'Blue Anakamoon', 2043103: 'One-Handed Axe Attack Scroll: Chaos' };
const byId = new Map(items.map(i => [i.id, i]));
const verification = Object.entries(check).map(([id, expect]) => {
  const it = byId.get(Number(id));
  return { id: Number(id), expect, found: it?.name ?? null, ok: it?.name === expect, icon: existsSync(join(ICON_DIR, `${id}.png`)) };
});
// what the game folder looked like at this extract: the hub compares it later to tell that the game was updated
try { const fp = fingerprint(DATA); if (fp) write('source-fingerprint.json', { ...fp, at: new Date().toISOString() }); } catch { /* the hub falls back to file times */ }
write('summary.json', {
  generated: new Date().toISOString(), version: versionUsed, iv: 'zero (masks only)',
  counts, itemKinds, itemsWithoutName: byKindMissing,
  iconFailures: iconFail.length, iconFailureSample: iconFail.slice(0, 20),
  problems, filesRead: [...filesRead].sort(), verification,
  notes: [
    'Mob and Skill data come from Data/Packs/*.ms (encrypted pack files), not Mob.wz/Skill.wz (empty indexes).',
    'Monster drops are server-side; the client files hold no drop tables, so mobs[].drops is null.',
    'statRange rule: see game-rules.mjs statRange().',
  ],
});
log(`done ${JSON.stringify(counts)}; problems ${problems.length}; icon failures ${iconFail.length}`);
for (const v of verification) log(`verify ${v.id}: expect "${v.expect}", found "${v.found}", icon ${v.icon}`);
