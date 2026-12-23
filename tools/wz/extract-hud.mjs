// HUD and screen-reading assets for the overlay trackers (read-only on the game files).
// Writes new images to hub/data/sprites/hud/ and the manifest hub/data/game/hud.json:
//   - layouts: the positions, gauge sizes and slot grids the client reads from StatusBar / StatusBar3 / Item / Skill / QuickSlot ...
//   - fonts: every bitmap digit font used for HUD numbers, each glyph with source, size, origin, existing sprite file,
//     plus one new atlas PNG per font (glyphs side by side) for template matching
//   - overlays: buff slot frame, the 16-step cooldown shade, stack timer, item cooldown and quick-slot cooldown
//   - buffs: every timed skill (per-level duration, cooldown) and timed item (duration, shared cooldown) with its icon;
//     item buff icons (info/icon, not extracted before) are written to hud/buff-items/
//   - potions: HP/MP recovery items with their icons
//   - the client font (UI/Font NotoSansKRMedium.img raw data), used for the buff countdown text
// Usage: node extract-hud.mjs
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameFiles } from './sprites-lib.mjs';
import { getPath } from './wz-reader.mjs';
import { decodeCanvas, encodePng } from './image.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const HUB = join(here, '../..');
const OUT = join(HUB, 'data/sprites/hud');
const MANIFEST = join(HUB, 'data/game/hud.json');
const LOG = fileURLToPath(new URL('../../../../../data/logs/wz-hud.log', import.meta.url));
mkdirSync(dirname(LOG), { recursive: true });
const log = (m) => { const l = `[${new Date().toISOString()}] extract-hud: ${m}`; console.log(l); appendFileSync(LOG, l + '\n'); };

const gf = new GameFiles(DATA);
const sprites = JSON.parse(readFileSync(join(HUB, 'data/game/sprites.json'), 'utf8'));
const bySource = new Map(sprites.entries.map((e) => [e.source.replace(/^.*?[.]wz[/]|^Packs[/][^/]+[/]/, ''), e.file]));
const problems = [];
const newFiles = [];
const step = (() => { const total = 9; let n = 0; return (what) => log(`${Math.round((++n * 100) / total)}% ${what}`); })();

// ---- helpers ----
const imgCache = {};
const img = (dir, name) => (imgCache[dir + name] ??= gf.parse(dir, name));
function canvas(dir, name, path) {
  const r = img(dir, name); if (!r) { problems.push(`${dir}/${name}: not found`); return null; }
  const node = getPath(r.tree, path); if (!node || node._type !== 'Canvas') { problems.push(`${dir}/${name}/${path}: no canvas`); return null; }
  let d = null; try { const x = gf.resolve(r, node); if (x) d = decodeCanvas(x.buf, x.px); } catch (e) { problems.push(`${dir}/${name}/${path}: ${e.message}`); }
  const short = `${dir.split('/').pop()}/${name}/${path}`.replace(/^[^/]+[/]/, (m) => m);
  const existing = bySource.get(`${name}/${path}`) || bySource.get(short) || null;
  return { source: `${r.file}/${name}/${path}`, width: d?.width ?? 0, height: d?.height ?? 0, originX: node.origin?.x ?? 0, originY: node.origin?.y ?? 0, ...(node.z != null ? { z: node.z } : {}), ...(node.delay != null ? { delay: node.delay } : {}), sprite: existing ? `sprites/${existing}` : null, _d: d };
}
const clean = (c) => { if (!c) return null; const { _d, ...rest } = c; return rest; };
function vec(dir, name, path) { const v = getPath(img(dir, name)?.tree, path); return v?._type === 'Vector' ? { x: v.x, y: v.y } : v ?? null; }
function save(rel, d, meaning, source, extra = {}) {
  const file = join(OUT, rel); mkdirSync(dirname(file), { recursive: true });
  const png = encodePng(d.rgba ?? d.data ?? d, d.width, d.height); writeFileSync(file, png);
  const e = { file: `sprites/hud/${rel}`, source, width: d.width, height: d.height, bytes: png.length, meaning, ...extra };
  newFiles.push(e); return e.file;
}

// ---- 1. layouts ----
const SB = ['UI', 'StatusBar.img'], SB3 = ['UI', 'StatusBar3.img'];
const layouts = {
  statusBar: {
    note: 'StatusBar.img: the classic 800-wide bottom bar. Positions are relative to the bar top-left (origin (0,0) of backgrnd). Canvas origins are negative offsets: draw position = -origin.',
    backgrnd: clean(canvas(...SB, 'backgrnd')), backgrnd2: clean(canvas(...SB, 'backgrnd2')), backgrnd1: clean(canvas(...SB, 'canvas:backgrnd1')),
    gaugeLabel: clean(canvas(...SB, 'canvas:gaugeLabel')), gaugeCover: clean(canvas(...SB, 'layer:gaugeCover')),
    posName: vec(...SB, 'vector:posName'), posJob: vec(...SB, 'vector:posJob'), posNumberLv: vec(...SB, 'vector:posNumberLv'),
    jobNameBox: { lt: vec(...SB, 'vector:JobNameLT'), rb: vec(...SB, 'vector:JobNameRB') },
    gauges: {
      hp: clean(canvas(...SB, 'gauge/layer:gaugeHp')), mp: clean(canvas(...SB, 'gauge/layer:gaugeMp')), exp: clean(canvas(...SB, 'gauge/layer:gaugeExp')),
      barrier: clean(canvas(...SB, 'gauge/layer:gaugeBarrier')), back: clean(canvas(...SB, 'gauge/canvas:gaugeBack')),
      posNumberHp: vec(...SB, 'gauge/vector:posNumberHp'), posNumberMp: vec(...SB, 'gauge/vector:posNumberMp'), posNumberExp: vec(...SB, 'gauge/vector:posNumberExp'),
      expGauge: { lt: vec(...SB, 'gauge/vector:ExpGaugeLeftTop'), rb: vec(...SB, 'gauge/vector:ExpGaugeRightBottom') },
    },
    alertHP: clean(canvas(...SB, 'alertHP/0')), alertMP: clean(canvas(...SB, 'alertMP/0')),
    buttons: Object.fromEntries(['CashShop', 'Menu', 'Shortcut', 'Mailbox', 'Equip', 'Inven', 'Stat', 'Skill', 'Key', 'QuickSlot', 'ChatLogMin'].map((b) => [b, { ...clean(canvas(...SB, `button:${b}/normal/0`)), id: getPath(img(...SB).tree, `button:${b}/id`) ?? null }])),
  },
  statusBar3: {
    note: 'StatusBar3.img/mainBar: the newer split HUD (status box bottom-centre, EXP bar along the bottom edge, menu buttons). status = wide screens, status800 = 800x600.',
    status: {
      backgrnd: clean(canvas(...SB3, 'mainBar/status/backgrnd')), cover: clean(canvas(...SB3, 'mainBar/status/layer:cover')), lv: clean(canvas(...SB3, 'mainBar/status/layer:Lv')),
      hp: clean(canvas(...SB3, 'mainBar/status/gauge/hp/layer:0')), mp: clean(canvas(...SB3, 'mainBar/status/gauge/mp/layer:0')), hpBarrier: clean(canvas(...SB3, 'mainBar/status/gauge/hp/layer:barrier')),
    },
    status800: {
      backgrnd: clean(canvas(...SB3, 'mainBar/status800/backgrnd')), cover: clean(canvas(...SB3, 'mainBar/status800/layer:cover')),
      hp: clean(canvas(...SB3, 'mainBar/status800/gauge/hp/layer:0')), mp: clean(canvas(...SB3, 'mainBar/status800/gauge/mp/layer:0')),
    },
    expBar: Object.fromEntries(['800', '1024', '1280', '1366', '1920'].map((w) => [w, { back: clean(canvas(...SB3, `mainBar/EXPBar/${w}/layer:back`)), gauge: clean(canvas(...SB3, `mainBar/EXPBar/${w}/layer:gauge`)), cover: clean(canvas(...SB3, `mainBar/EXPBar/${w}/layer:cover`)) }])),
    menu: Object.fromEntries(['CashShop', 'Event', 'Character', 'Community', 'Setting', 'Menu'].map((b) => [b, clean(canvas(...SB3, `mainBar/menu/button:${b}/normal/0`))])),
  },
  inventory: {
    note: 'Item.img: the inventory window. Tabs 0..5 = Equip, Use, Set-up, Etc, Cash (and a sixth slot). Slot (c, r) top-left = slot_pos + (c*(32+slot_space_x), r*(32+slot_space_y)) is the assumed rule; verify on a screenshot. Meso text is drawn by the client font right-aligned to vector:Meso.',
    backgrnd: clean(canvas('UI', 'Item.img', 'backgrnd')),
    tabs: [0, 1, 2, 3, 4, 5].map((i) => clean(canvas('UI', 'Item.img', `Tab/enabled/${i}`))),
    slotGrid: { cols: vec('UI', 'Item.img', 'pos/slot_col'), rows: vec('UI', 'Item.img', 'pos/slot_row'), spaceX: vec('UI', 'Item.img', 'pos/slot_space_x'), spaceY: vec('UI', 'Item.img', 'pos/slot_space_y'), first: vec('UI', 'Item.img', 'pos/slot_pos') },
    meso: vec('UI', 'Item.img', 'AutoBuild/vector:Meso'), mesoButton: clean(canvas('UI', 'Item.img', 'AutoBuild/button:Coin/normal/0')),
    activeIcon: clean(canvas('UI', 'Item.img', 'canvas:activeIcon')),
    marks: { cash: clean(canvas('UI', 'Item.img', 'Cash')), equipped: clean(canvas('UI', 'Item.img', 'Equipped')), timeLimit: clean(canvas('UI', 'Item.img', 'timeLimit/0')), expired: clean(canvas('UI', 'Item.img', 'expired/0')), barrier: clean(canvas('UI', 'Item.img', 'Barrier/0')), releaseKey: clean(canvas('UI', 'Item.img', 'releaseKey/0')), newItem: clean(canvas('UI', 'Item.img', 'New/inventory/0')) },
  },
  storage: { tradeBlock: clean(canvas('UI', 'Storage.img', 'Trunk/tradeBlock')), trunkMeso: vec('UI', 'Storage.img', 'Trunk/vector:trunkMeso'), myMeso: vec('UI', 'Storage.img', 'Trunk/vector:myMeso') },
  cashLocker: { backgrnd: clean(canvas('UI', 'CashShopUI.img', 'cashLocker/backgrnd')), itemSlot: clean(canvas('UI', 'CashShopUI.img', 'cashLocker/canvas:itemSlot')), listLT: vec('UI', 'CashShopUI.img', 'cashLocker/vector:list_lt') },
  skillWindow: { backgrnd: clean(canvas('UI', 'Skill.img', 'backgrnd')), entry: clean(canvas('UI', 'Skill.img', 'entry/skill0')), posIcon: vec('UI', 'Skill.img', 'entry/posIcon'), posName: vec('UI', 'Skill.img', 'entry/posName'), posLevel: vec('UI', 'Skill.img', 'entry/posLevel'), listLT: vec('UI', 'Skill.img', 'vector:entryList_lt'), listRB: vec('UI', 'Skill.img', 'vector:entryList_rb'), sp: vec('UI', 'Skill.img', 'vector:sp') },
  quickSlot: { backgrnd: clean(canvas('UI', 'QuickSlot.img', 'layer:backgrnd')) },
  partyHP: { bar: clean(canvas('UI', 'PartyHP.img', 'GaugeBar/bar')), graduation: clean(canvas('UI', 'PartyHP.img', 'GaugeBar/graduation')), gauge: clean(canvas('UI', 'PartyHP.img', 'GaugeBar/gauge')) },
  eventTimer: { backgrnd: clean(canvas('UI', 'Event.img', 'timer1/backgrnd')), offsetMin: vec('UI', 'Event.img', 'timer1/offsetMin'), offsetSec: vec('UI', 'Event.img', 'timer1/offsetSec') },
};
step('layouts');

// ---- 2. bitmap digit fonts + atlases ----
const FONTS = [
  ['statusbar-gauge', SB, 'gauge/number', 'HP/MP/EXP numbers on the classic bar: "[cur/max]" and "12.34%"'],
  ['statusbar-gauge2', SB, 'gauge/number2', 'classic bar second number font (recovery / change pop-ups)'],
  ['statusbar-gauge3', SB, 'gauge/number3', 'classic bar third number font (damage / loss)'],
  ['statusbar-level', SB, 'lvNumber', 'character level on the classic bar (Basic.img/LevelNo)'],
  ['mainbar-gauge', SB3, 'mainBar/status/gauge/number', 'HP/MP numbers on the StatusBar3 status box'],
  ['mainbar-level', SB3, 'mainBar/status/lvNumber', 'level on the StatusBar3 status box'],
  ['mainbar-exp', SB3, 'mainBar/EXPBar/number', 'EXP numbers on the StatusBar3 EXP bar'],
  ['mainbar800-gauge', SB3, 'mainBar/status800/gauge/number', 'HP/MP numbers on the 800x600 StatusBar3 status box'],
  ['mainbar800-level', SB3, 'mainBar/status800/lvNumber', 'level on the 800x600 StatusBar3 status box'],
  ['item-count', ['UI', 'Basic.img'], 'ItemNo', 'stack counts drawn on item icons (inventory, quick slots: potion stock)'],
  ['level-no', ['UI', 'Basic.img'], 'LevelNo', 'level digits (Basic.img/LevelNo)'],
  ['cooldown-small', ['UI', 'QuickSlot.img'], 'skillCooldownNumber/0', 'skill cooldown seconds on quick slots, small'],
  ['cooldown-medium', ['UI', 'QuickSlot.img'], 'skillCooldownNumber/1', 'skill cooldown seconds on quick slots, medium'],
  ['cooldown-large', ['UI', 'QuickSlot.img'], 'skillCooldownNumber/2', 'skill cooldown seconds on quick slots, large'],
  ['event-timer', ['UI', 'Event.img'], 'timer1/number', 'event / map timer minutes and seconds'],
];
const NAMES = { slash: '/', '\\': '/', '[': '[', ']': ']', '%': '%', '.': '.', ',': ',', '-': '-', '+': '+', blank: ' ' };
const fonts = {};
for (const [name, [dir, im], base, meaning] of FONTS) {
  const node = getPath(img(dir, im)?.tree, base); if (!node) { problems.push(`font ${name}: ${im}/${base} not found`); continue; }
  const glyphs = {}, decoded = [];
  for (const k of Object.keys(node)) {
    if (k.startsWith('_') || node[k]?._type !== 'Canvas') continue;
    const c = canvas(dir, im, `${base}/${k}`); if (!c?._d) continue;
    const ch = /^[0-9]$/.test(k) ? k : NAMES[k] ?? k;
    glyphs[k] = { char: ch, meaning: `${/^[0-9]$/.test(k) ? 'digit "' + k + '"' : 'sign "' + ch + '"'} of the ${name} font`, ...clean(c) };
    decoded.push([k, c._d]);
  }
  // atlas: glyphs left to right in key order, 1 px transparent gap, top-aligned
  const W = decoded.reduce((s, [, d]) => s + d.width + 1, 0), H = Math.max(...decoded.map(([, d]) => d.height));
  const rgba = Buffer.alloc(W * H * 4); let x = 0; const cells = {};
  for (const [k, d] of decoded) { for (let y = 0; y < d.height; y++) d.rgba.copy(rgba, (y * W + x) * 4, y * d.width * 4, (y + 1) * d.width * 4); cells[k] = { x, w: d.width, h: d.height }; x += d.width + 1; }
  const atlas = W && H ? save(`fonts/${name}.png`, { rgba, width: W, height: H }, `atlas of the ${name} font (${meaning}); cells in hud.json fonts.${name}.cells`, `${im}/${base}/*`) : null;
  fonts[name] = { source: `${dir}/${im}/${base}`, meaning, glyphs, atlas, cells };
}
step(`fonts: ${Object.keys(fonts).length}`);

// ---- 3. buff and cooldown overlays ----
const seq = (dir, im, base, n) => Array.from({ length: n }, (_, i) => clean(canvas(dir, im, `${base}/${i}`))).filter(Boolean);
const overlays = {
  buffSlot: { meaning: 'frame drawn behind each buff icon in the top-right duration area', ...clean(canvas('UI', 'BuffIcon.img', 'IconBase/0')) },
  buffShade: { meaning: 'SkillIcon.img/CoolTime: 16 dark masks over a 32x32 icon, frame k = elapsed share k/16 (greying that grows as the buff runs out)', frames: seq('UI', 'SkillIcon.img', 'CoolTime', 16) },
  stackTime: { meaning: 'SkillIcon.img/StackTime: 16 masks for stacking timers', frames: seq('UI', 'SkillIcon.img', 'StackTime', 16) },
  disabled: { meaning: 'SkillIcon.img/Disable: icon disabled cover', ...clean(canvas('UI', 'SkillIcon.img', 'Disable/0')) },
  skillWindowCooltime: { meaning: 'Skill.img/cooltime: cooldown masks in the skill window', frames: seq('UI', 'Skill.img', 'cooltime', 16) },
  quickSlotCooldown: { meaning: 'QuickSlot.img/skillCooldownEff: 16 shades, frame k covers the bottom (32-2k) rows of the slot (a top-down wipe)', frames: seq('UI', 'QuickSlot.img', 'skillCooldownEff', 16) },
  itemCooldown: { meaning: 'Item.img/cooltime: same wipe for items with a use cooldown (Power Elixir 30 s, ...)', frames: seq('UI', 'Item.img', 'cooltime', 16) },
};
step('overlays');

// ---- 4. timed skills ----
const skills = JSON.parse(readFileSync(join(HUB, 'data/game/skills.json'), 'utf8'));
const items = JSON.parse(readFileSync(join(HUB, 'data/game/items.json'), 'utf8'));
const buffSkills = skills.filter((s) => Object.values(s.levels || {}).some((l) => l.time || l.cooltime)).map((s) => {
  const lv = Object.entries(s.levels || {});
  const jobImg = String(Math.floor(s.id / 10000)).padStart(3, '0') + '.img';
  const se = sprites.entries.find((e) => e.file === `skills/${s.id}/icon.png`); const ic = se ? { source: se.source, width: se.width, height: se.height, originX: se.originX, originY: se.originY, sprite: 'sprites/' + se.file } : canvas('Skill', jobImg, `skill/${s.id}/icon`);
  return {
    id: s.id, name: s.name, job: s.job, jobBook: s.jobBook, maxLevel: s.maxLevel,
    icon: { ...clean(ic), sprite: existsSync(join(HUB, `data/sprites/skills/${s.id}/icon.png`)) ? `sprites/skills/${s.id}/icon.png` : ic?.sprite ?? null, disabled: existsSync(join(HUB, `data/sprites/skills/${s.id}/iconDisabled.png`)) ? `sprites/skills/${s.id}/iconDisabled.png` : null },
    timeSec: Object.fromEntries(lv.filter(([, l]) => l.time).map(([k, l]) => [k, l.time])),
    cooltimeSec: Object.fromEntries(lv.filter(([, l]) => l.cooltime).map(([k, l]) => [k, l.cooltime])),
    kind: lv.some(([, l]) => l.time) ? 'buff' : 'cooldown',
  };
});
step(`timed skills: ${buffSkills.length}`);

// ---- 5. timed items (buff icons come from info/icon, extracted here) and potions ----
function itemIcon(it, folder) {
  const pre = String(it.id).padStart(8, '0'), im = pre.slice(0, 4) + '.img';
  const dir = it.id >= 5000000 ? 'Item/Cash' : it.id >= 4000000 ? 'Item/Etc' : it.id >= 3000000 ? 'Item/Install' : 'Item/Consume';
  const c = canvas(dir, im, `${pre}/info/icon`), raw = bySource.get(`${im}/${pre}/info/iconRaw`);
  let file = null;
  if (c?._d) file = save(`${folder}/${it.id}.png`, c._d, `info/icon of ${it.name} (${it.id}): the picture with its shadow, as drawn in the buff area and slots`, c.source, { originX: c.originX, originY: c.originY });
  return { icon: file, iconSource: c?.source ?? null, width: c?.width ?? 0, height: c?.height ?? 0, originX: c?.originX ?? 0, originY: c?.originY ?? 0, iconRaw: raw ? `sprites/${raw}` : null };
}
const buffItems = items.filter((x) => x.spec?.time).map((x) => ({ id: x.id, name: x.name, timeSec: Math.round(x.spec.time / 1000), effect: Object.fromEntries(Object.entries(x.spec).filter(([k]) => k !== 'time')), cooldownSec: x.info?.useCooldown ?? null, sharedCooldownWith: x.info?.useCooldownSharedItemID ?? null, ...itemIcon(x, 'buff-items') }));
step(`timed items: ${buffItems.length}`);
const potions = items.filter((x) => !x.spec?.time && x.spec && (x.spec.hp || x.spec.mp || x.spec.hpR || x.spec.mpR)).map((x) => ({ id: x.id, name: x.name, hp: x.spec.hp ?? 0, mp: x.spec.mp ?? 0, hpR: x.spec.hpR ?? 0, mpR: x.spec.mpR ?? 0, price: x.price ?? null, cooldownSec: x.info?.useCooldown ?? null, sharedCooldownWith: x.info?.useCooldownSharedItemID ?? null, ...itemIcon(x, 'potions') }));
step(`potions: ${potions.length}`);

// ---- 6. trade flags of cash items (from items.json; the full game scan is scan-trade-flags.mjs) ----
const cash = items.filter((x) => x.cash);
const trade = {
  note: 'Client data flags only. No item in client 779 has equipTradeBlock or tradeAvailable (checked by scan-trade-flags.mjs over Item/* and Character/*): "untradeable after use / after equip" is a server rule, not a client flag. The inventory draws no trade mark; the tooltip text says it.',
  cashItems: cash.length,
  cashTradeBlock: cash.filter((x) => x.tradeBlock).map((x) => ({ id: x.id, name: x.name })),
  cashAccountSharable: cash.filter((x) => x.accountSharable).length,
  cashTimeLimited: cash.filter((x) => x.timeLimited).length,
  allItems: { tradeBlock: items.filter((x) => x.tradeBlock).length, accountSharable: items.filter((x) => x.accountSharable).length, notSale: items.filter((x) => x.notSale).length, only: items.filter((x) => x.only).length, quest: items.filter((x) => x.quest).length, timeLimited: items.filter((x) => x.timeLimited).length },
};
step('trade flags');

// ---- 7. the client font (raw TrueType/OpenType bytes inside UI/Font/NotoSansKRMedium.img) ----
let font = null;
try {
  const w = gf.wz('UI/Font/Font_000.wz'); const off = w.index.get('NotoSansKRMedium.img');
  const offs = [...w.index.values()].sort((a, b) => a - b); const end = offs.find((o) => o > off) ?? w.buf.length;
  const region = w.buf.subarray(off, end);
  // sfnt header: 0x00010000 or "OTTO", then numTables; take the first spot whose table directory holds "cmap"
  let at = -1;
  for (let i = 0; i < region.length - 12 && at < 0; i++) {
    const tag = region.readUInt32BE(i);
    if (tag !== 0x00010000 && tag !== 0x4f54544f) continue;
    const n = region.readUInt16BE(i + 4); if (n < 5 || n > 40) continue;
    for (let t = 0; t < n; t++) if (region.toString('latin1', i + 12 + t * 16, i + 16 + t * 16) === 'cmap') { at = i; break; }
  }
  if (at >= 0) {
    const n = region.readUInt16BE(at + 4); let size = 0;
    for (let t = 0; t < n; t++) { const o = region.readUInt32BE(at + 12 + t * 16 + 8), l = region.readUInt32BE(at + 12 + t * 16 + 12); size = Math.max(size, o + l); }
    const bytes = region.subarray(at, at + size), ext = region.readUInt32BE(at) === 0x4f54544f ? 'otf' : 'ttf';
    const file = join(OUT, `font/NotoSansKRMedium.${ext}`); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes);
    font = { file: `sprites/hud/font/NotoSansKRMedium.${ext}`, source: 'UI/Font/Font_000.wz/NotoSansKRMedium.img/FONT_DATA', bytes: bytes.length, meaning: 'the client text font (LanguageFont.img: English -> NotoSansKRMedium). Buff countdown digits, meso amount, character name and job are drawn with it, not with bitmap glyphs' };
    newFiles.push({ ...font, width: 0, height: 0 });
  } else problems.push('font: no sfnt header found in NotoSansKRMedium.img');
} catch (e) { problems.push('font: ' + e.message); }
step(`font: ${font ? font.bytes + ' bytes' : 'not found'}`);

// ---- 8. manifest ----
const manifest = {
  generated: new Date().toISOString(), clientVersion: 779, dataDir: DATA,
  method: 'hub/tools/wz/extract-hud.mjs (read-only; wz-reader + sprites-lib + image). sprite = file already in hub/data/sprites; file = new file in hub/data/sprites/hud',
  counts: { fonts: Object.keys(fonts).length, glyphs: Object.values(fonts).reduce((s, f) => s + Object.keys(f.glyphs).length, 0), timedSkills: buffSkills.length, timedItems: buffItems.length, potions: potions.length, newFiles: newFiles.length },
  layouts, fonts, overlays, font, buffs: { skills: buffSkills, items: buffItems }, potions, trade, newFiles, problems,
};
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1));
step(`manifest written: ${newFiles.length} new files, ${problems.length} problems`);
if (problems.length) log('problems: ' + problems.slice(0, 30).join(' | '));
