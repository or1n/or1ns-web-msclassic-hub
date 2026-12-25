// Quick items-only extract from MapleStory Classic WZ files (read-only) into data/game/items-basic.json.
// The hub reads items.json and summary.json from extract-all.mjs; this script must not overwrite them with its smaller format.
// Usage: node extract-items.mjs [gameDataDir]
import { mkdirSync, writeFileSync, appendFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WzFile } from './wz-reader.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DATA = (process.argv[2] || 'C:/Nexon/Library/maplestorycw/appdata/Data').replace(/[/]$/, '');
const OUT = join(here, '../../data/game');
const LOG = fileURLToPath(new URL('../../../../../data/logs/wz-extract.log', import.meta.url));

mkdirSync(dirname(LOG), { recursive: true });
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  appendFileSync(LOG, line + '\n');
}

const filesRead = [];
let versionUsed = null;
function open(rel) {
  const w = new WzFile(join(DATA, rel));
  versionUsed = w.detectVersion();
  filesRead.push(rel);
  return w;
}

// Collect { id: {name, desc} } from a String image, at any nesting depth.
function collectNames(node, out) {
  for (const [k, v] of Object.entries(node)) {
    if (!v || typeof v !== 'object') continue;
    if (/^[0-9]+$/.test(k) && ('name' in v || 'desc' in v)) out.set(Number(k), { name: v.name ?? '', desc: v.desc ?? '' });
    else collectNames(v, out);
  }
}

// Keep numeric/boolean/string scalar info fields; skip canvases and nested trees.
function scalars(info) {
  const o = {};
  for (const [k, v] of Object.entries(info || {})) {
    if (typeof v === 'number' || typeof v === 'boolean') o[k] = v;
  }
  return o;
}

const REQ = { reqLevel: 'level', reqJob: 'job', reqSTR: 'str', reqDEX: 'dex', reqINT: 'int', reqLUK: 'luk', reqPOP: 'fame' };
const TOP = new Set(['price', 'slotMax', 'tradeBlock', 'only', 'quest', 'timeLimited', 'cash', 'notSale', 'accountSharable']);

function genderOf(id) {
  const g = Math.floor(id / 1000) % 10;
  return g === 0 ? 'male' : g === 1 ? 'female' : 'any';
}

function buildItem(id, kind, slot, info, names) {
  const s = scalars(info);
  const req = { level: 0, job: 0, str: 0, dex: 0, int: 0, luk: 0, fame: 0 };
  const stats = {};
  const item = { id, name: names.get(id)?.name ?? '', desc: names.get(id)?.desc ?? '', kind };
  if (slot) item.slot = slot;
  for (const [k, v] of Object.entries(s)) {
    if (k in REQ) req[REQ[k]] = v;
    else if (TOP.has(k)) item[k] = v;
    else stats[k] = v;
  }
  item.cash = !!s.cash || kind === 'Cash' || kind === 'Pet';
  if (kind === 'Eqp') item.gender = genderOf(id);
  if (typeof info?.islot === 'string') item.islot = info.islot;
  item.req = req;
  item.stats = stats;
  return item;
}

log(`start, data dir ${DATA}`);
const names = { Eqp: new Map(), Consume: new Map(), Etc: new Map(), Ins: new Map(), Cash: new Map(), Pet: new Map() };
const str = open('String/String_000.wz');
for (const img of str.listImages()) {
  const kind = img.path.replace('.img', '');
  if (kind in names) { collectNames(str.parseImage(img.offset), names[kind]); log(`String ${img.path}: ${names[kind].size} names`); }
}

const items = [];
// Equips: each Character/<slot> folder with numeric .img files.
const EQUIP_SLOTS = ['Accessory', 'Cap', 'Cape', 'Coat', 'Glove', 'Longcoat', 'Pants', 'PetEquip', 'Ring', 'Shield', 'Shoes', 'Weapon', 'TamingMob'];
for (const slot of EQUIP_SLOTS) {
  const dir = join(DATA, 'Character', slot);
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /_[0-9]{3}[.]wz$/.test(f)) : [];
  let n = 0;
  for (const f of files) {
    const w = open(`Character/${slot}/${f}`);
    for (const img of w.listImages()) {
      const id = Number(img.path.replace('.img', ''));
      if (!Number.isFinite(id)) continue;
      try {
        const t = w.parseImage(img.offset);
        items.push(buildItem(id, 'Eqp', slot, t.info, names.Eqp)); n++;
      } catch (e) { log(`skip ${slot}/${img.path}: ${e.message}`); }
    }
  }
  log(`Character/${slot}: ${n} items`);
}

// Bundled items: Item/<folder>/<prefix>.img/<id>/info; Pet is one .img per pet.
const BUNDLES = [['Consume', 'Consume'], ['Etc', 'Etc'], ['Install', 'Ins'], ['Cash', 'Cash'], ['Pet', 'Pet']];
for (const [folder, kind] of BUNDLES) {
  const dir = join(DATA, 'Item', folder);
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /_[0-9]{3}[.]wz$/.test(f)) : [];
  let n = 0;
  for (const f of files) {
    const w = open(`Item/${folder}/${f}`);
    for (const img of w.listImages()) {
      try {
        const t = w.parseImage(img.offset);
        if (kind === 'Pet') { items.push(buildItem(Number(img.path.replace('.img', '')), kind, null, t.info, names.Pet)); n++; continue; }
        for (const [k, v] of Object.entries(t)) {
          if (!/^[0-9]+$/.test(k)) continue;
          const it = buildItem(Number(k), kind, null, v?.info, names[kind]);
          if (v?.spec) it.spec = scalars(v.spec);
          items.push(it); n++;
        }
      } catch (e) { log(`skip ${folder}/${img.path}: ${e.message}`); }
    }
  }
  log(`Item/${folder}: ${n} items`);
}

items.sort((a, b) => a.id - b.id);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'items-basic.json'), JSON.stringify(items, null, 1));

const counts = {};
for (const it of items) counts[it.kind] = (counts[it.kind] || 0) + 1;
const check = { 1002002: 'Red Skullcap', 1002017: 'Metal Koif', 1007100: 'Fine Black Hanbok Hat', 2043103: '(axe attack scroll)', 1050035: 'Blue Anakamoon' };
const byId = new Map(items.map(i => [i.id, i]));
const verification = Object.entries(check).map(([id, expect]) => ({ id: Number(id), expect, found: byId.get(Number(id))?.name ?? null, gender: byId.get(Number(id))?.gender ?? null }));
const summary = {
  generated: new Date().toISOString(), total: items.length, counts,
  iv: 'zero (00 00 00 00): masks only', version: versionUsed,
  filesRead, verification,
  sample: items.filter((_, i) => i % Math.max(1, Math.floor(items.length / 10)) === 0).slice(0, 10),
};
writeFileSync(join(OUT, 'summary-basic.json'), JSON.stringify(summary, null, 1));
log(`done: ${items.length} items ${JSON.stringify(counts)}`);
for (const v of verification) log(`verify ${v.id}: expect ${v.expect}, found ${v.found}, gender ${v.gender}`);
