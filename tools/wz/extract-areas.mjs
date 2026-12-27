// Weapon reach (Character/Afterimage) and monster / item skill hit areas (Packs/Skill_*.ms), read only, into data/game/reach.json and hitareas.json.
// Run by extract-all.mjs, or alone: node extract-areas.mjs [gameDataDir]
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WzFile, parseImgBuffer } from './wz-reader.mjs';
import { MsFile } from './ms-file.mjs';
import { reachRows, areaRows } from './game-rules.mjs';

export function extractAreas(DATA, OUT, problems = []) {
  const reach = [], areas = [];
  const dir = join(DATA, 'Character/Afterimage');
  for (const f of existsSync(dir) ? readdirSync(dir).filter(f => /_[0-9]{3}[.]wz$/.test(f)) : []) {
    const w = new WzFile(join(dir, f));
    w.detectVersion();
    for (const i of w.listImages()) {
      try { reach.push(...reachRows(i.path.replace('.img', ''), w.parseImage(i.offset))); } catch (e) { problems.push(`Afterimage/${i.path}: ${e.message}`); }
    }
  }
  const packs = join(DATA, 'Packs');
  for (const f of existsSync(packs) ? readdirSync(packs).filter(f => /^skill_.*[.]ms$/i.test(f)) : []) {
    const ms = new MsFile(join(packs, f));
    for (const e of ms.entries) {
      const mob = e.name.match(/MobSkill[/]([0-9]+)[.]img$/), item = /ItemSkill[.]img$/.test(e.name);
      if (!mob && !item) continue;
      try {
        const t = parseImgBuffer(ms.read(e), 0);
        if (mob) areas.push(...areaRows('mob', Number(mob[1]), t.level));
        else for (const [id, s] of Object.entries(t)) areas.push(...areaRows('item', Number(id), s?.level));
      } catch (err) { problems.push(`${e.name}: ${err.message}`); }
    }
  }
  writeFileSync(join(OUT, 'reach.json'), JSON.stringify(reach));
  writeFileSync(join(OUT, 'hitareas.json'), JSON.stringify(areas));
  return { reach: reach.length, hitareas: areas.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [];
  const DATA = process.argv[2] || 'C:/Nexon/Library/maplestorycw/appdata/Data';
  console.log(extractAreas(DATA, join(dirname(fileURLToPath(import.meta.url)), '../../data/game'), problems), problems);
}
