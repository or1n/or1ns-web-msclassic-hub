// What the API returns for game data: plain objects with chosen fields (DTOs), never raw database rows.
// Each *Dto takes a row of its game_* table; list versions are short, detail versions add the rest.

const P = (s, d = null) => { if (s == null) return d; try { return JSON.parse(s); } catch { return d; } };
export const iconUrl = (gameId, has = true) => (has ? `/data/icons/game/${gameId}.png` : null);

// req.job is a bit mask: 1 Warrior, 2 Magician, 4 Bowman, 8 Thief, 16 Pirate; 0 = every class.
/** @type {Array<[number, string]>} */
const JOBS = [[1, "Warrior"], [2, "Magician"], [4, "Bowman"], [8, "Thief"], [16, "Pirate"]];
/** @param {number} mask */
export const jobNames = (mask) => (!mask ? ["Any"] : JOBS.filter(([b]) => mask & b).map(([, n]) => n));

// game stat key -> the hub's stat name (the same names as item_stats.std_stat)
export const GAME_STAT = { incSTR: "str", incDEX: "dex", incINT: "int", incLUK: "luk", incWAT: "watk", incPAD: "watk", incMAD: "matk", incPDD: "wdef", incMDD: "mdef",
  incACC: "acc", incEVA: "avoid", incSpeed: "speed", incJump: "jump", incMHP: "hp", incMMP: "mp", incCRT: "crit", incCRD: "crit_dmg", incLEV: "level" };
export const STAT_LABEL = { str: "STR", dex: "DEX", int: "INT", luk: "LUK", watk: "W.ATK", matk: "M.ATK", wdef: "W.DEF", mdef: "M.DEF", acc: "ACC", avoid: "AVOID",
  speed: "Speed", jump: "Jump", hp: "HP", mp: "MP", crit: "Crit rate", crit_dmg: "Crit damage", level: "Level" };
const renameStats = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [GAME_STAT[k] || k, v]));
const FLAGS = ["quest", "only", "tradeBlock", "accountSharable", "notSale", "timeLimited"];

/** Short item: for lists and links. */
export function gameItemDto(r) {
  return { game_id: r.game_id, name: r.name || null, kind: r.kind, cash: !!r.cash, slot: r.slot ?? null, req_level: r.req_level ?? 0, icon: iconUrl(r.game_id, !!r.has_icon) };
}
/** Whole item: requirements, stats, the stat range (min / average / max per stat), slots, gender, price, description, flags. */
export function gameItemDetailDto(r) {
  const j = P(r.json, {}), range = P(r.stat_range_json, null);
  return {
    ...gameItemDto(r),
    description: r.description ? String(r.description).replace(/\\r\\n|\\n/g, "\n") : null,
    req: { level: r.req_level ?? 0, job: r.req_job ?? 0, jobs: jobNames(r.req_job), str: r.req_str ?? 0, dex: r.req_dex ?? 0, int: r.req_int ?? 0, luk: r.req_luk ?? 0, fame: r.req_fame ?? 0 },
    stats: renameStats(P(r.stats_json, {})),
    stat_range: range ? Object.fromEntries(Object.entries(range).map(([k, v]) => [GAME_STAT[k] || k, { base: v.base, min: v.min, avg: v.average, max: v.max, spread: v.spread }])) : null,
    slots: r.slots ?? null, gender: r.gender ?? null, price: r.price ?? null, set_id: r.set_id ?? null, islot: r.islot ?? null,
    spec: P(r.spec_json, null), info: P(r.info_json, null), slot_max: r.slot_max ?? null, unit_price: r.unit_price ?? null,
    flags: Object.fromEntries(FLAGS.filter((f) => j[f] != null).map((f) => [f, j[f]])),
  };
}

export function scrollDto(r) {
  return { game_id: r.game_id, name: r.name, success: r.success, destroy: r.destroy, target: r.target_name, target_category: r.target_category, stats: renameStats(P(r.stats_json, {})), price: r.price ?? null, icon: iconUrl(r.game_id) };
}
export function scrollDetailDto(r) {
  const j = P(r.json, {});
  return { ...scrollDto(r), description: r.description ? String(r.description).replace(/\\r\\n|\\n/g, "\n") : null, equip_id_prefix: j.target?.equipIdPrefix ?? null, other: j.other ?? null };
}

export function mobDto(r) {
  return { id: r.id, name: r.name, level: r.level, hp: r.hp, mp: r.mp, exp: r.exp, boss: !!r.boss, undead: !!r.undead, maps: P(r.maps_json, []).length };
}
export function mobDetailDto(r) {
  const j = P(r.json, {});
  return { ...mobDto(r), maps: P(r.maps_json, []), attack: j.pad ?? null, magic_attack: j.mad ?? null, defense: j.pdd ?? null, magic_defense: j.mdd ?? null, accuracy: j.acc ?? null,
    avoid: j.eva ?? null, speed: j.speed ?? null, elements: j.elements ?? {}, skills: j.skills ?? null, location_hints: j.locationHints ?? [],
    // from wz-lab's mobAttacks.json, merged into this row's json by game-import.mjs (null when that extract has not been run)
    attacks: Array.isArray(j.attacks) ? j.attacks : null, stagger_ms: j.staggerMs ?? null, revives_into: Array.isArray(j.revivesInto) ? j.revivesInto : [] };
}

export function npcDto(r) { return { id: r.id, name: r.name, func: r.func || null, maps: P(r.maps_json, []).length }; }
export function npcDetailDto(r) {
  const j = P(r.json, {});
  return { ...npcDto(r), maps: P(r.maps_json, []), lines: Object.values(j.lines || {}).filter((x) => typeof x === "string").slice(0, 40) };
}

export function questDto(r) { return { id: r.id, name: r.name, parent: r.parent || null, area: r.area, start_npc: r.start_npc, end_npc: r.end_npc, min_level: r.min_level }; }
export function questDetailDto(r) {
  const j = P(r.json, {});
  const rw = j.rewards || {};
  return { ...questDto(r), summary: (j.summary || []).filter((x) => typeof x === "string"), requirements: j.requirements || {},
    rewards: { exp: rw.exp ?? 0, meso: rw.meso ?? 0, fame: rw.fame ?? 0, items: Array.isArray(rw.items) ? rw.items : [], skills: Array.isArray(rw.skills) ? rw.skills : [], next_quest: rw.nextQuest ?? null } };
}

export function skillDto(r) { return { id: r.id, job: r.job, job_book: r.job_book, name: r.name, max_level: r.max_level }; }
export function skillDetailDto(r) {
  const j = P(r.json, {});
  return { ...skillDto(r), description: j.desc ? String(j.desc).replace(/\\r\\n|\\n/g, "\n") : null, level_text: j.levelDesc || {}, req: j.req || {}, levels: j.levels || {}, common: j.common ?? null };
}

export function mapDto(r) { return { id: r.id, name: r.name, street: r.street, region: r.region, town: !!r.town, mobs: P(r.mobs_json, []).length, npcs: P(r.npcs_json, []).length }; }
export function mapDetailDto(r) {
  const j = P(r.json, {});
  return { ...mapDto(r), description: j.desc || null, return_map: r.return_map, bgm: j.bgm ?? null, mobs: P(r.mobs_json, []), npcs: P(r.npcs_json, []),
    portals: (Array.isArray(j.portals) ? j.portals : Object.values(j.portals || {})).map((p) => ({ name: p.pn ?? p.name ?? null, to_map: p.tm ?? p.toMap ?? null })).filter((p) => p.to_map != null && p.to_map !== 999999999) };
}

/** The credit block's data: client version, when and how it was read, and the counts (all from game_meta). */
export function metaDto(m) {
  if (!m) return null;
  return { client_version: m.client_version, extracted_at: m.extracted_at, method: m.method, counts: m.counts, problems: m.problems, notes: m.notes, imported_at: m.imported_at,
    credit: "MapleStory and all its art, sprites, icons and game data are by Nexon (originally Wizet). Extracted from the MapleStory Classic client at C:/Nexon/Library/maplestorycw with our own extractor (msclassic/apps/hub/tools/wz: PKG1 .wz reader and encrypted .ms packs, ms-file.mjs ported from WzComparerR2, MIT), by or1n. Used non-commercially; all rights Nexon." };
}

/** One sprites.json entry, whatever its shape: only short plain fields go out. */
export function spriteDto(e, i) {
  if (!e || typeof e !== "object") return { id: i, name: String(e) };
  const o = { id: e.id ?? i };
  for (const [k, v] of Object.entries(e)) if (k !== "id" && (typeof v === "string" || typeof v === "number" || typeof v === "boolean") && String(v).length < 300 && Object.keys(o).length < 12) o[k] = v;
  return o;
}
