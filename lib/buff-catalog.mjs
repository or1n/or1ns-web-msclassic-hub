// Every buff the game client has a duration for, tied to its skill id, name and job: the list Maple Watch and MWatch recognise from
// the game's own pictures (formulas/buff-icons.mjs), with no recording by the player. Built from the game extract (data/game/hud.json).
// Beginner and every class's 1st and 2nd job; the 3rd job is parked until the game has it (see formulas/jobs.mjs).
import { readFile, access } from "node:fs/promises";
import { join } from "node:path";

/** job code in the game files -> name, class and job tier (0 Beginner, 1 first job, 2 second job). */
export const JOBS = {
  0: ["Beginner", "Beginner", 0],
  100: ["Warrior", "Warrior", 1], 110: ["Fighter", "Warrior", 2], 120: ["Page", "Warrior", 2], 130: ["Spearman", "Warrior", 2],
  200: ["Magician", "Magician", 1], 210: ["F/P Wizard", "Magician", 2], 220: ["I/L Wizard", "Magician", 2], 230: ["Cleric", "Magician", 2],
  300: ["Bowman", "Bowman", 1], 310: ["Hunter", "Bowman", 2], 320: ["Crossbowman", "Bowman", 2],
  400: ["Thief", "Thief", 1], 410: ["Assassin", "Thief", 2], 420: ["Bandit", "Thief", 2],
};
const pad7 = (id) => String(id).padStart(7, "0");
export const ASSETS = {
  plate: "/data/sprites/ui/BuffIcon/IconBase/0.png",
  shades: Array.from({ length: 16 }, (_, k) => `/data/sprites/ui/SkillIcon/CoolTime/${k}.png`),
};

/** What a game item's effect fields say, in the names the Maple Watch pick list uses (key, stat, label, value). */
const SPEC = { pad: ["attack_power", "ap", "Attack power"], mad: ["m_atk", "matk", "Magic attack"], acc: ["acc", "acc", "Accuracy"], eva: ["avoid", "avoid", "Avoidability"], speed: ["speed", "speed", "Speed"],
  jump: ["jump", "jump", "Jump"], crt: ["crit", "critRate", "Critical rate"], crd: ["cdmg", "critDmg", "Critical damage"], pdd: ["w_def", "wdef", "Weapon defense"], mdd: ["m_def", "mdef", "Magic defense"],
  hp: ["hp", "hp", "HP"], mp: ["mp", "mp", "MP"], hpR: ["hp_pct", "hpPct", "HP %"], mpR: ["mp_pct", "mpPct", "MP %"], expBuff: ["exp_buff", "exp", "EXP bonus"], morph: ["morph", "morph", "Transformation"], thaw: ["thaw", "thaw", "Thaw"] };
export function specEffects(spec) { return Object.entries(spec || {}).filter(([k, v]) => SPEC[k] && v).map(([k, v]) => ({ key: SPEC[k][0], stat: SPEC[k][1], label: SPEC[k][2], value: v })); }
/**
 * One entry of /api/buffs: what the game files hold (name, text, effects, length) wins over a captured card; the card only keeps
 * what the files do not hold (drops, shop stock, stacking rule).
 * @param {any} card the entry built from a captured card @param {any} [game] the buffCatalog item of the same buff
 */
export function preferGame(card, game) {
  if (!game) return card;
  return { ...card, game_id: game.id, name: game.name || card.name, description: game.description || card.description,
    effects: game.effects?.length ? game.effects : card.effects, duration_min: game.timeSec ? Math.round((game.timeSec / 60) * 100) / 100 : card.duration_min, source: "game files + meowdb.com + cozy.markets" };
}

/** A length named in an item's text ("for 15 minutes"), in seconds, for items whose effect fields carry no time. */
export function secondsFromText(text) { const m = /(?:for|lasts?)\s+(\d+)\s*(second|sec|minute|min|hour)/i.exec(String(text || "")); return m ? Number(m[1]) * (/^h/i.test(m[2]) ? 3600 : /^m/i.test(m[2]) ? 60 : 1) : 0; }

/** @param {string} DATA the hub's data folder */
export async function buffCatalog(DATA) {
  const hud = await readFile(join(DATA, "game", "hud.json"), "utf8").then(JSON.parse, () => ({ buffs: {} })), skills = [], items = [];   // no game extract yet (a fresh install or container): an empty catalog, not an error
  for (const s of hud.buffs.skills || []) {
    const j = JOBS[s.job]; const file = `sprites/skills/${pad7(s.id)}/icon.png`;
    if (!j || !s.name || !(await access(join(DATA, file)).then(() => true, () => false))) continue;   // admin and event skills, and the parked 3rd job, are not listed
    skills.push({ kind: "skill", id: s.id, name: s.name, job: s.job, jobName: j[0], class: j[1], tier: j[2], maxLevel: s.maxLevel, timeSec: s.timeSec ?? null, cooltimeSec: s.cooltimeSec ?? null,
      icon: `/data/sprites/skills/${pad7(s.id)}/icon.png`, placeX: -(s.icon?.originX ?? 0), placeY: 32 - (s.icon?.originY ?? 32) });
  }
  for (const s of hud.buffs.items || []) {
    items.push({ kind: "item", id: s.id, name: s.name, timeSec: s.timeSec ?? null, cooldownSec: s.cooldownSec ?? null, sharedCooldownWith: s.sharedCooldownWith ?? null,
      icon: `/data/sprites/hud/buff-items/${s.id}.png`, placeX: -(s.originX ?? 0), placeY: 32 - (s.originY ?? 32) });
  }
  // items that name a length only in their text (the crafting kits: "for 15 minutes"): no effect-time field, no buff picture of their own, so the item's picture at 0, 0
  const all = await readFile(join(DATA, "game", "items.json"), "utf8").then(JSON.parse, () => ({})), have = new Set(items.map((q) => q.id));
  for (const x of Array.isArray(all) ? all : Object.values(all)) {
    if (have.has(x.id) || x.kind !== "Consume" || x.spec?.time) continue; const sec = secondsFromText(x.desc); if (!sec || !(await access(join(DATA, `icons/game/${x.id}.png`)).then(() => true, () => false))) continue;
    items.push({ kind: "item", id: x.id, name: x.name, timeSec: sec, timeFrom: "description", cooldownSec: null, sharedCooldownWith: null, icon: `/data/icons/game/${x.id}.png`, placeX: 0, placeY: 0, approx: true });
  }
  const desc = new Map(); for (const x of Array.isArray(all) ? all : Object.values(all)) desc.set(x.id, x);
  for (const e of items) { const g = desc.get(e.id); e.description = String(g?.desc ?? "").replace(/\\n/g, " ").replace(/\[[^\]]*\]/g, "").trim(); e.effects = specEffects(g?.spec); }
  skills.sort((a, b) => a.job - b.job || a.id - b.id); items.sort((a, b) => a.id - b.id);
  return { clientVersion: hud.clientVersion ?? null, assets: ASSETS, skills, items };
}
