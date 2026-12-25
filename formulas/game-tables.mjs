// MapleStory Classic tables and growth formulas from meowdb.com/msclassic/formulas (leveling, spawns, pets). Pure functions.
// Tests: shared/node/game-tables.test.mjs (checked against the published tables).

// ---- EXP ----
/** EXP needed to go from `level` to the next (levels 1-99). */
export function expToNext(level) {
  if (level < 1 || level > 99) return null;
  if (level <= 5) return (Math.floor((level * level) / 2) + 15) * level;
  if (level <= 50) { const q = Math.floor((level * level) / 3); return (q + 19) * q; }
  let e = expToNext(50);
  for (let l = 51; l <= level; l++) e = Math.trunc(e * (l <= 89 ? 1.0548 : 2.1));
  return e;
}
export const totalExp = (level) => { let t = 0; for (let l = 1; l <= level; l++) t += expToNext(l); return t; };
/** EXP lost when you die; luk is base LUK (points you put in). A Safety Charm stops it. */
export const deathExpLoss = (level, baseLuk) => Math.floor((expToNext(level) * (5 + 20 / baseLuk)) / 100);
export const meso = { pile: (monsterLevel, roll = 100) => Math.floor((Math.floor((21 * monsterLevel) / 10) + 3) * roll / 100), range: (lv) => [meso.pile(lv, 90), meso.pile(lv, 110)] };
const roundHalfUp = (x) => Math.floor(x + 0.5);
/** One member's EXP from a party kill. */
export function partyExp({ mobExp, mobMaxHp, partyDamage, yourLevel, eligibleLevels, yourDamage, eligibleMembers, damagers }) {
  const pool = (mobExp * partyDamage) / mobMaxHp;
  const share = Math.max(1, roundHalfUp(pool * (0.8 * yourLevel / eligibleLevels + 0.2 * yourDamage / partyDamage)));
  const bonus = Math.min(0.3, 0.1 * (eligibleMembers - 1)) + 0.05 * (damagers - 1);
  const bonusExp = bonus > 0 ? Math.max(1, roundHalfUp(share * bonus)) : 0;
  return { share, bonusExp, total: share + bonusExp };
}

// ---- Growth ----
export const CLASS_GROWTH = { Beginner: { hp: 16, mp: 12, hpAdv: 0, mpAdv: 0 }, Warrior: { hp: 28, mp: 12, hpAdv: 350, mpAdv: 150 }, Bowman: { hp: 22, mp: 17, hpAdv: 250, mpAdv: 250 }, Thief: { hp: 22, mp: 17, hpAdv: 250, mpAdv: 250 }, Magician: { hp: 16, mp: 22, hpAdv: 150, mpAdv: 350 } };
export function hpMp({ job = "Thief", level, maxHpPct = 0, maxMpPct = 0, equipHp = 0, equipMp = 0 }) {
  const g = CLASS_GROWTH[job] || CLASS_GROWTH.Beginner;
  const B = Math.min(level, 10) - 1, C = Math.max(0, level - 10), A = job === "Beginner" ? 0 : 1 + (level >= 30 ? 1 : 0) + (level >= 70 ? 1 : 0);
  const baseHp = job === "Beginner" ? 50 + 16 * (level - 1) : 50 + 16 * B + g.hpAdv * A + g.hp * C;
  const baseMp = job === "Beginner" ? 5 + 12 * (level - 1) : 5 + 12 * B + g.mpAdv * A + g.mp * C;
  return { hp: Math.trunc(baseHp * (1 + maxHpPct / 100)) + equipHp, mp: Math.trunc(baseMp * (1 + maxMpPct / 100)) + equipMp };
}
export const totalAp = (level) => 25 + 5 * (level - 1);
export const freeAp = (level) => totalAp(level) - 16;
export const sp = { first: (lv) => (lv < 10 ? 0 : 1 + 3 * (Math.min(lv, 30) - 10)), second: (lv) => (lv < 30 ? 0 : 1 + 3 * (Math.min(lv, 70) - 30)), third: (lv) => (lv < 70 ? 0 : 1 + 3 * (lv - 70)) };

// ---- Citizenship and crafting ----
export const CITIZEN = [null, ["Traveler", 12, 0], ["Visitor", 17, 1500], ["Helpful Stranger", 22, 3500], ["Recognized Guest", 27, 4000], ["Town Resident", 32, 4500], ["Trusted Neighbor", 37, 5000], ["Distinguished Citizen", 42, 5500], ["Town Patron", 47, 6000], ["Guardian of the Village", 52, 6500], ["Citizen of Honor", 57, 8500]];
export const shopDiscountPct = (grade) => (grade >= 10 ? 25 : 2 * grade + 3);
export const storageDiscountPct = (grade) => 5 * grade;
/** Shop price for a citizen of `grade` in their town. */
export const citizenPrice = (base, grade) => Math.round((base * (100 - (grade > 0 ? shopDiscountPct(grade) : 0))) / 100);
export const dailyContribution = (grade) => 100 + (grade - 1) * 25;
export const weeklyDonation = (grade) => 700 + (grade - 1) * 175;
// Crafting EXP per level (cap 9): 50, then trunc(previous x 1.32) + 100. OSMS Data Explorer (https://osmsdataexplorer.com) CC BY 4.0, @ohmi; not confirmed in game.
export const craftExp = (level) => { if (level < 1 || level > 9) return null; let e = 50; for (let l = 2; l <= level; l++) e = Math.trunc(e * 1.32) + 100; return e; };
export const CRAFT_EXP = [null, ...Array.from({ length: 9 }, (_, i) => craftExp(i + 1))];
export const craftCharLevel = (cl) => (cl <= 1 ? 10 : 5 * cl);

// ---- Spawns ----
export const SPAWN_TICK = 7.56;
export const timedReady = (timerSec) => SPAWN_TICK / Math.max(timerSec + 3.78, SPAWN_TICK);
export const spawnsPerHourWave = () => 3600 / SPAWN_TICK;
export const spawnsPerHourTimed = (timerSec) => 3600 / (timerSec + 3.78);
export function mobCapacity({ xmin, xmax, ymin, ymax, mobRate = 1, players = 1, wavePoints = 0, timedTimers = [] }) {
  const W = xmax - xmin - 40, H = ymax - ymin + 330;
  const M = Math.min(40, Math.max(1, Math.floor((Math.max(W, 800) * Math.max(H - 450, 600) * mobRate) / 128000)));
  const bonus = Math.floor(0.75 * Math.max(players - 5, 0));
  const ready = wavePoints + timedTimers.reduce((s, t) => s + timedReady(t), 0);
  return Math.min(M + bonus, ready);
}
/** Kills and EXP per hour from a published figure, scaled by how much of the map's spawn ceiling you use. */
export function killsPerHour({ publishedKills, publishedExp, capacity, wavePoints = 0, timedTimers = [], killsPerCycle, uptime = 1 }) {
  const cycles = 3600 / SPAWN_TICK, ready = wavePoints + timedTimers.reduce((s, t) => s + timedReady(t), 0);
  const supply = Math.min(1, capacity / ready) * ready * cycles;
  const frac = Math.min(1, (killsPerCycle * cycles) / supply) * uptime;
  return { supply: Math.round(supply), kills: Math.round(publishedKills * frac), exp: Math.round(publishedExp * frac) };
}

// ---- Pets ----
export const PET_CLOSENESS = [0, 0, 1, 3, 6, 14, 31, 60, 108, 181, 287, 434, 632, 891, 1224, 1642, 2161, 2793, 3557, 4467, 5542, 6801, 8263, 9950, 11882, 14084, 16578, 19391, 22547, 26074, 30000];   // index = level
export function petLevel(closeness) { let l = 1; for (let i = 1; i <= 30; i++) if (closeness >= PET_CLOSENESS[i]) l = i; return { level: l, toNext: l >= 30 ? 0 : PET_CLOSENESS[l + 1] - closeness }; }
export const PET_LIFESPAN = { "Brown Kitty": [30, 2], "Brown Puppy": [30, 3], "Pink Bunny": [30, 2], "Mini Kargo": [90, 3], "Black Kitty": [30, 2], "White Bunny": [30, 2], "Husky": [7, 2], "Black Pig": [30, 5], "Panda": [3, 4], "Dino Boy": [3, 4], "Dino Girl": [90, 4], "Maple Snail": [30, 1], "Monkey": [90, 4], "White Tiger": [90, 2], "Elephant": [90, 5], "Dasher": [90, 2], "Robot": [90, 2], "Mini Yeti": [90, 3], "Turkey": [30, 2], "Penguin": [90, 2], "Black Bunny": [30, 2], "Husky (Alt)": [30, 2], "Porcupine": [90, 3], "Jr. Reaper": [90, 2], "Snowman": [90, 2], "Orange Tiger": [90, 2], "Skunk": [90, 2], "Kino": [90, 2], "Gorilla Robo": [90, 2], "Crys.Rudolph": [90, 3], "Toucan": [90, 3], "White Duck": [90, 3], "Golden Pig": [90, 5] };   // [lifespan days, hunger rate]
export const petFood = (fullness) => Math.min(100, fullness + 30);
export const petFeedCloseness = (fullness) => (fullness >= 100 ? -1 : fullness <= 75 ? 1 : 0);
/** Pet Auto HP/MP drinks when HP after the hit is below this share of max HP; warning is the System Options setting (1-20, 0 = off). */
export const autoPotionBelow = (maxHp, warning) => (warning ? (maxHp * warning * 5) / 100 : 0);
export const PET_SEARCH_BOX = { x: 125, xExpanded: 275, up: 50, down: 10 };
