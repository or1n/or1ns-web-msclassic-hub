// The game's own data, read from the MapleStory Classic client (tools/wz writes data/game/*.json), imported into the hub database.
// Tables: game_items (keyed by the real game item id), game_scrolls, game_mobs, game_npcs, game_quests, game_skills, game_maps,
// game_extras, and one game_meta row (client version, extraction time, method, counts). Every table keeps the whole record as
// json next to the columns that are searched or sorted, so nothing from the client is lost.
//
// Extra tables (game_footholds, game_reactors, game_mounts, game_morphs, game_tables, game_sounds, game_map_stats) come from a second,
// independent tool: msclassic/apps/wz-lab (`node cli.mjs hub --out <this hub's data/game dir>`). wz-lab is a separate,
// independently-releasable reader; the hub never imports its source or runs it, only reads the plain JSON files it leaves
// in EXTRA_CATEGORIES below, the same way it already reads tools/wz's own files. Decision recorded in both READMEs
// (hub/README.md "Game data" and wz-lab/README.md "Hub extras"): wz-lab writes only the categories tools/wz does not
// produce, under new file names (footholds.json, mobAttacks.json, reactors.json, mounts.json, morphs.json, sounds.json,
// tables.json, mapStats.json) so it never overwrites items/npcs/quests/skills/maps/mobs.json, which stay tools/wz's own output.
// Monster attack geometry (mobAttacks.json) is merged additively into game_mobs' existing json column (new keys only,
// nothing from tools/wz's mob record is ever dropped). The other extra tables are independent lookups, upserted per id
// (never DELETE-then-reinsert) so a partial wz-lab run can never drop rows a previous run already wrote.
//
// Run at hub start (importGameIfNewer) and by hand (scripts/import-game.mjs). Always-run CREATE ... IF NOT EXISTS: the live
// database's user_version is past the MIGRATIONS list, so new migrations would never run.
import { readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { txBegin, txCommit, txRollback } from "./sql.mjs";
import { ident, tableInfo } from "./sql-ident.mjs";
import { AREA_SQL, AREA_FILES, importAreas } from "./game-areas.mjs";

/** Bump when the importer changes what it writes (a column, a rule): the next start re-imports even when the game files did not change. */
export const IMPORTER_VERSION = 4;
/** The derived tables the importer rebuilds (and the only names it ever builds into SQL). */
const GAME_TABLES = ["game_items", "game_scrolls", "game_mobs", "game_npcs", "game_quests", "game_skills", "game_maps", "game_extras",
  "game_quest_items", "game_recipes", "game_recipe_items", "game_commodity"];

export const GAME_SQL = `
  CREATE TABLE IF NOT EXISTS game_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    client_version TEXT, extracted_at TEXT, method TEXT, counts_json TEXT, problems_json TEXT, notes_json TEXT,
    source_mtime INTEGER, imported_at TEXT
  );
  CREATE TABLE IF NOT EXISTS game_items (
    game_id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT, description TEXT, cash INTEGER NOT NULL DEFAULT 0,
    slot TEXT, islot TEXT, vslot TEXT, slots INTEGER, gender TEXT, price INTEGER, set_id INTEGER,
    req_level INTEGER, req_job INTEGER, req_str INTEGER, req_dex INTEGER, req_int INTEGER, req_luk INTEGER, req_fame INTEGER,
    stats_json TEXT, stat_range_json TEXT, spec_json TEXT, info_json TEXT, slot_max INTEGER, unit_price REAL,
    has_icon INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS game_items_name ON game_items(LOWER(name));
  CREATE INDEX IF NOT EXISTS game_items_kind ON game_items(kind);
  CREATE TABLE IF NOT EXISTS game_scrolls (
    game_id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, success INTEGER, destroy INTEGER, price INTEGER,
    target_category INTEGER, target_name TEXT, stats_json TEXT, json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS game_mobs (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, level INTEGER, hp INTEGER, mp INTEGER, exp INTEGER, boss INTEGER, undead INTEGER,
    elem_attr TEXT, maps_json TEXT, json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS game_npcs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, func TEXT, maps_json TEXT, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_quests (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent TEXT, area INTEGER, start_npc INTEGER, end_npc INTEGER, min_level INTEGER, json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS game_quests_start_npc ON game_quests(start_npc);   -- NPC page: quests this NPC starts or ends (EXPLAIN: was a scan)
  CREATE INDEX IF NOT EXISTS game_quests_end_npc ON game_quests(end_npc);
  CREATE TABLE IF NOT EXISTS game_skills (
    id INTEGER PRIMARY KEY, job INTEGER, job_book TEXT, name TEXT NOT NULL, max_level INTEGER, json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS game_maps (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, street TEXT, region TEXT, town INTEGER, return_map INTEGER, mobs_json TEXT, npcs_json TEXT, json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS game_extras (name TEXT PRIMARY KEY, json TEXT NOT NULL);
  -- Items a quest hands out: phase 'reward' (on completion) or 'start' (on accepting). Items a quest takes away are not listed.
  CREATE TABLE IF NOT EXISTS game_quest_items (
    quest_id INTEGER NOT NULL, phase TEXT NOT NULL, seq INTEGER NOT NULL, item_id INTEGER NOT NULL, count INTEGER NOT NULL, prop INTEGER, job INTEGER, gender INTEGER,
    PRIMARY KEY (quest_id, phase, seq)
  );
  CREATE INDEX IF NOT EXISTS game_quest_items_item ON game_quest_items(item_id);
  -- The client's own crafting recipes (Etc/CraftRecipe): discipline is the crafting skill id.
  CREATE TABLE IF NOT EXISTS game_recipes (
    discipline INTEGER NOT NULL, level INTEGER NOT NULL, seq INTEGER NOT NULL, item_id INTEGER NOT NULL, count INTEGER, exp INTEGER, meso INTEGER, time_ms INTEGER,
    req_skill_level INTEGER, json TEXT NOT NULL, PRIMARY KEY (discipline, level, seq)
  );
  CREATE INDEX IF NOT EXISTS game_recipes_item ON game_recipes(item_id);
  CREATE TABLE IF NOT EXISTS game_recipe_items (
    discipline INTEGER NOT NULL, level INTEGER NOT NULL, seq INTEGER NOT NULL, item_id INTEGER NOT NULL, count INTEGER, PRIMARY KEY (discipline, level, seq, item_id)
  );
  CREATE INDEX IF NOT EXISTS game_recipe_items_item ON game_recipe_items(item_id);
  -- Cash shop listings (Etc/Commodity): price in NX, period in days, on_sale as the client says it.
  CREATE TABLE IF NOT EXISTS game_commodity (
    sn INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, count INTEGER, price INTEGER, period INTEGER, on_sale INTEGER NOT NULL, gender INTEGER, term_start INTEGER, term_end INTEGER
  );
  CREATE INDEX IF NOT EXISTS game_commodity_item ON game_commodity(item_id);
  -- From wz-lab (optional; see the file header). Upserted per id, never wiped, so a partial wz-lab run keeps earlier rows.
  CREATE TABLE IF NOT EXISTS game_footholds (map_id INTEGER NOT NULL, fh_id INTEGER NOT NULL, x1 INTEGER, y1 INTEGER, x2 INTEGER, y2 INTEGER, PRIMARY KEY (map_id, fh_id));
  CREATE INDEX IF NOT EXISTS game_footholds_map ON game_footholds(map_id);
  CREATE TABLE IF NOT EXISTS game_reactors (id INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_mounts (id INTEGER PRIMARY KEY, name TEXT, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_morphs (id INTEGER PRIMARY KEY, name TEXT, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_tables (name TEXT PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_map_stats (map_id INTEGER PRIMARY KEY, mob_rate REAL, mob_capacity INTEGER, spawn_points INTEGER, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS game_sounds (file TEXT NOT NULL, path TEXT NOT NULL, duration_ms INTEGER, bytes INTEGER, json TEXT NOT NULL, PRIMARY KEY (file, path));
`;

export const CATEGORIES = ["items", "scrolls", "mobs", "npcs", "quests", "skills", "maps", "extras"];
/** Optional files from wz-lab (`node cli.mjs hub`), read beside tools/wz's own files; missing ones are skipped, never wiped. */
export const EXTRA_CATEGORIES = ["footholds", "mobAttacks", "reactors", "mounts", "morphs", "sounds", "tables", "mapStats"];
// How the data was read; stored in game_meta and shown by the Wiki's credit block (never hard-coded in a page).
export const METHOD = "WZ PKG1 reader and .ms pack reader in tools/wz (the .ms reader is ported from WzComparerR2, MIT licence)";

const J = (v) => (v == null ? null : JSON.stringify(v));
const int = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const read = (dir, name) => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));

/** Newest modification time (ms) of the game files in dir, or 0 when they are missing. */
export function gameFilesMtime(dir) {
  let t = 0;
  for (const c of [...CATEGORIES, ...EXTRA_CATEGORIES, ...AREA_FILES, "summary"]) { const f = join(dir, c + ".json"); if (existsSync(f)) t = Math.max(t, Math.floor(statSync(f).mtimeMs)); }
  return t;
}

/** Creates the derived tables and indexes (IF NOT EXISTS, no migration: they are rebuilt from the game files). */
export function ensureGameTables(db) {
  db.exec(GAME_SQL);
  db.exec(AREA_SQL);
  // game_meta is kept between imports, so a column added later is added here (guarded, idempotent)
  if (!tableInfo(db, "game_meta").some((c) => c.name === "importer_version")) db.exec("ALTER TABLE game_meta ADD COLUMN importer_version INTEGER");
}

/**
 * wz-lab's optional extra files (footholds, reactors, mounts, morphs, tables, sounds; mobAttacks is handled in importGame,
 * merged into game_mobs). Each present file is upserted per id (ON CONFLICT DO UPDATE), never DELETE-then-reinsert, so a
 * partial or older wz-lab run can only add or refresh rows, never drop ones a fuller run already wrote. A missing file is
 * skipped entirely (previously-imported rows for that category are left untouched). Returns per-category counts (only
 * for files that were present). Called inside importGame's own transaction.
 */
function importGameExtra(db, dir) {
  const counts = {};
  const foot = existsSync(join(dir, "footholds.json")) ? read(dir, "footholds") : null;
  if (Array.isArray(foot)) {
    const ins = db.prepare(`INSERT INTO game_footholds (map_id, fh_id, x1, y1, x2, y2) VALUES (?,?,?,?,?,?)
      ON CONFLICT(map_id, fh_id) DO UPDATE SET x1=excluded.x1, y1=excluded.y1, x2=excluded.x2, y2=excluded.y2`);
    for (const f of foot) ins.run(int(f.mapId), int(f.id), int(f.x1), int(f.y1), int(f.x2), int(f.y2));
    counts.footholds = foot.length;
  }
  const reactors = existsSync(join(dir, "reactors.json")) ? read(dir, "reactors") : null;
  if (Array.isArray(reactors)) {
    const ins = db.prepare("INSERT INTO game_reactors (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json");
    for (const r of reactors) ins.run(r.id, JSON.stringify(r));
    counts.reactors = reactors.length;
  }
  const mounts = existsSync(join(dir, "mounts.json")) ? read(dir, "mounts") : null;
  if (Array.isArray(mounts)) {
    const ins = db.prepare("INSERT INTO game_mounts (id, name, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json");
    for (const m of mounts) ins.run(m.id, m.info?.name ?? null, JSON.stringify(m));
    counts.mounts = mounts.length;
  }
  const morphs = existsSync(join(dir, "morphs.json")) ? read(dir, "morphs") : null;
  if (Array.isArray(morphs)) {
    const ins = db.prepare("INSERT INTO game_morphs (id, name, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json");
    for (const m of morphs) ins.run(m.id, m.info?.name ?? null, JSON.stringify(m));
    counts.morphs = morphs.length;
  }
  const tables = existsSync(join(dir, "tables.json")) ? read(dir, "tables") : null;
  if (tables && typeof tables === "object" && !Array.isArray(tables)) {
    const ins = db.prepare("INSERT INTO game_tables (name, json) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET json = excluded.json");
    for (const [k, v] of Object.entries(tables)) ins.run(k, JSON.stringify(v));
    counts.tables = Object.keys(tables).length;
  }
  const sounds = existsSync(join(dir, "sounds.json")) ? read(dir, "sounds") : null;
  if (Array.isArray(sounds)) {
    const ins = db.prepare(`INSERT INTO game_sounds (file, path, duration_ms, bytes, json) VALUES (?,?,?,?,?)
      ON CONFLICT(file, path) DO UPDATE SET duration_ms=excluded.duration_ms, bytes=excluded.bytes, json=excluded.json`);
    for (const s of sounds) ins.run(s.file, s.path ?? "", int(s.durationMs), int(s.bytes), JSON.stringify(s));
    counts.sounds = sounds.length;
  }
  const mapStats = existsSync(join(dir, "mapStats.json")) ? read(dir, "mapStats") : null;
  if (Array.isArray(mapStats)) {
    const ins = db.prepare(`INSERT INTO game_map_stats (map_id, mob_rate, mob_capacity, spawn_points, json) VALUES (?,?,?,?,?)
      ON CONFLICT(map_id) DO UPDATE SET mob_rate=excluded.mob_rate, mob_capacity=excluded.mob_capacity, spawn_points=excluded.spawn_points, json=excluded.json`);
    for (const m of mapStats) ins.run(int(m.mapId), m.mobRate ?? null, int(m.mobCapacity), int(m.spawnPoints), JSON.stringify(m));
    counts.map_stats = mapStats.length;
  }
  return counts;
}

/**
 * Lookup tables taken out of records already read: items handed out by quests, crafting recipes and cash shop listings, so "how do I
 * get this item" is one indexed query. Rebuilt with the other derived tables (inside importGame's transaction).
 */
function importGameLookups(db, quests, extras) {
  const counts = { quest_items: 0, recipes: 0, recipe_items: 0, commodity: 0 };
  const insQ = db.prepare("INSERT INTO game_quest_items (quest_id, phase, seq, item_id, count, prop, job, gender) VALUES (?,?,?,?,?,?,?,?)");
  for (const q of quests) {
    for (const [phase, list] of [["reward", q.rewards?.items], ["start", q.startActions?.item]]) {
      Object.values(list || {}).forEach((x, seq) => {
        const item = int(x?.id), count = x?.count == null ? 1 : int(x.count);
        if (item == null || !(count > 0)) return;   // a negative count is an item the quest takes
        insQ.run(q.id, phase, seq, item, count, int(x.prop), int(x.job), int(x.gender));
        counts.quest_items++;
      });
    }
  }
  const insR = db.prepare("INSERT INTO game_recipes (discipline, level, seq, item_id, count, exp, meso, time_ms, req_skill_level, json) VALUES (?,?,?,?,?,?,?,?,?,?)");
  const insG = db.prepare("INSERT INTO game_recipe_items (discipline, level, seq, item_id, count) VALUES (?,?,?,?,?) ON CONFLICT(discipline, level, seq, item_id) DO UPDATE SET count = count + excluded.count");
  for (const levels of Object.values(extras["Etc/CraftRecipe"] || {})) {
    for (const [level, list] of Object.entries(levels)) {
      for (const [seq, r] of Object.entries(list)) {
        const skill = int(r.Conditions?.SkillCheck?.SkillID), item = int(r.Results?.item);
        if (skill == null || item == null) continue;
        insR.run(skill, int(level), int(seq), item, int(r.Results.count), int(r.Results.exp), int(r.Meso) ?? 0, int(r.ProcessTimeMS), int(r.Conditions.SkillCheck.reqSkillLevel), JSON.stringify(r));
        counts.recipes++;
        for (const g of Object.values(r.Ingredients || {})) if (int(g.item) != null) { insG.run(skill, int(level), int(seq), int(g.item), int(g.count)); counts.recipe_items++; }
      }
    }
  }
  const insC = db.prepare("INSERT INTO game_commodity (sn, item_id, count, price, period, on_sale, gender, term_start, term_end) VALUES (?,?,?,?,?,?,?,?,?)");
  for (const c of Object.values(extras["Etc/Commodity"] || {})) {
    if (int(c.SN) == null || int(c.ItemId) == null) continue;
    insC.run(int(c.SN), int(c.ItemId), int(c.Count), int(c.Price), int(c.Period), c.OnSale ? 1 : 0, int(c.Gender), int(c.termStart), int(c.termEnd));
    counts.commodity++;
  }
  return counts;
}

/** Reads data/game/*.json into the game tables (all replaced in one transaction). Returns per-category counts. */
export function importGame(db, dir, { iconDir = null, now = new Date().toISOString() } = {}) {
  const summary = existsSync(join(dir, "summary.json")) ? read(dir, "summary") : {};
  const data = Object.fromEntries(CATEGORIES.map((c) => [c, existsSync(join(dir, c + ".json")) ? read(dir, c) : null]));
  const hasIcon = (id) => (iconDir ? existsSync(join(iconDir, id + ".png")) : false);
  const counts = {};
  txBegin(db);
  try {
    // another importer version may have other columns: the derived tables are made again (game_meta is kept)
    const built = tableInfo(db, "game_meta").some((c) => c.name === "importer_version") ? db.prepare("SELECT importer_version AS v FROM game_meta WHERE id = 1").get()?.v : null;
    if (built !== IMPORTER_VERSION) for (const t of GAME_TABLES) db.exec(`DROP TABLE IF EXISTS ${ident(t, GAME_TABLES)}`);
    ensureGameTables(db);
    for (const t of GAME_TABLES) db.exec(`DELETE FROM ${ident(t, GAME_TABLES)}`);
    const items = data.items || [];
    const insI = db.prepare(`INSERT INTO game_items (game_id, name, kind, description, cash, slot, islot, vslot, slots, gender, price, set_id,
      req_level, req_job, req_str, req_dex, req_int, req_luk, req_fame, stats_json, stat_range_json, spec_json, info_json, slot_max, unit_price, has_icon, json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let icons = 0;
    for (const it of items) {
      const r = it.req || {}, icon = hasIcon(it.id); if (icon) icons++;
      insI.run(it.id, it.name || "", it.kind ?? null, it.desc || null, it.cash ? 1 : 0, it.slot ?? null, it.islot ?? null, it.vslot ?? null, int(it.slots), it.gender ?? null,
        int(it.price), int(it.setItemID ?? it.info?.setItemID), int(r.level), int(r.job), int(r.str), int(r.dex), int(r.int), int(r.luk), int(r.fame),
        J(it.stats || {}), J(it.statRange || null), J(it.spec || null), J(it.info || null), int(it.slotMax), it.unitPrice ?? null, icon ? 1 : 0, JSON.stringify(it));
    }
    counts.items = items.length; counts.icons = icons; counts.nameless = items.filter((i) => !i.name).length;
    const sc = data.scrolls || [];
    const insS = db.prepare("INSERT INTO game_scrolls (game_id, name, description, success, destroy, price, target_category, target_name, stats_json, json) VALUES (?,?,?,?,?,?,?,?,?,?)");
    for (const s of sc) insS.run(s.id, s.name || "", s.desc || null, int(s.success), int(s.destroy), int(s.price), int(s.target?.category), s.target?.name ?? null, J(s.stats || {}), JSON.stringify(s));
    counts.scrolls = sc.length;
    const mobs = data.mobs || [];
    // wz-lab's mobAttacks.json (optional): richer attack geometry per mob id, merged additively into the json column.
    // New keys only (attacks/mob_skill_details/stagger_ms/recovery/revives_into); nothing tools/wz already wrote is dropped
    // or overwritten, so a partial wz-lab extract (missing some mob ids) never loses what a fuller run added earlier.
    const extraMobAttacks = existsSync(join(dir, "mobAttacks.json")) ? read(dir, "mobAttacks") : null;
    const mobAttacksById = new Map((extraMobAttacks || []).map((a) => [a.id, a]));
    const insM = db.prepare("INSERT INTO game_mobs (id, name, level, hp, mp, exp, boss, undead, elem_attr, maps_json, json) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    for (const m of mobs) {
      const atk = mobAttacksById.get(m.id);
      const merged = atk ? { ...m, attacks: m.attacks ?? atk.attacks, mobAttackSkills: m.mobAttackSkills ?? atk.skills, staggerMs: m.staggerMs ?? atk.staggerMs, recovery: m.recovery ?? atk.recovery, revivesInto: m.revivesInto ?? atk.revivesInto } : m;
      insM.run(m.id, m.name || "", int(m.level), int(m.hp), int(m.mp), int(m.exp), m.boss ? 1 : 0, m.undead ? 1 : 0, m.elemAttr || null, J(m.maps || []), JSON.stringify(merged));
    }
    counts.mobs = mobs.length;
    counts.mob_attacks = mobAttacksById.size;
    const npcs = data.npcs || [];
    const insN = db.prepare("INSERT INTO game_npcs (id, name, func, maps_json, json) VALUES (?,?,?,?,?)");
    for (const n of npcs) insN.run(n.id, n.name || "", n.func || null, J(n.maps || []), JSON.stringify(n));
    counts.npcs = npcs.length;
    const qs = data.quests || [];
    const insQ = db.prepare("INSERT INTO game_quests (id, name, parent, area, start_npc, end_npc, min_level, json) VALUES (?,?,?,?,?,?,?,?)");
    for (const q of qs) insQ.run(q.id, q.name || "", q.parent || null, int(q.area), int(q.startNpc), int(q.endNpc), int(q.requirements?.start?.lvmin), JSON.stringify(q));
    counts.quests = qs.length;
    const sk = data.skills || [];
    const insK = db.prepare("INSERT INTO game_skills (id, job, job_book, name, max_level, json) VALUES (?,?,?,?,?,?)");
    for (const s of sk) insK.run(s.id, int(s.job), s.jobBook || null, s.name || "", int(s.maxLevel), JSON.stringify(s));
    counts.skills = sk.length;
    const maps = data.maps || [];
    const insP = db.prepare("INSERT INTO game_maps (id, name, street, region, town, return_map, mobs_json, npcs_json, json) VALUES (?,?,?,?,?,?,?,?,?)");
    for (const m of maps) insP.run(m.id, m.name || "", m.street || null, m.region || null, m.info?.town ? 1 : 0, int(m.info?.returnMap), J(m.mobs || []), J(m.npcs || []), JSON.stringify(m));
    counts.maps = maps.length;
    const ex = data.extras && typeof data.extras === "object" && !Array.isArray(data.extras) ? data.extras : {};
    const insX = db.prepare("INSERT INTO game_extras (name, json) VALUES (?, ?)");
    for (const [k, v] of Object.entries(ex)) insX.run(k, JSON.stringify(v));
    counts.extras = Object.keys(ex).length;
    Object.assign(counts, importGameLookups(db, qs, ex), importGameExtra(db, dir), importAreas(db, dir, sk, mobs));
    db.prepare(`INSERT INTO game_meta (id, client_version, extracted_at, method, counts_json, problems_json, notes_json, source_mtime, imported_at, importer_version) VALUES (1,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET client_version=excluded.client_version, extracted_at=excluded.extracted_at, method=excluded.method, counts_json=excluded.counts_json,
      problems_json=excluded.problems_json, notes_json=excluded.notes_json, source_mtime=excluded.source_mtime, imported_at=excluded.imported_at, importer_version=excluded.importer_version`)
      .run(summary.version != null ? String(summary.version) : null, summary.generated ?? null, METHOD, JSON.stringify(counts), J(summary.problems || []), J(summary.notes || []), gameFilesMtime(dir), now, IMPORTER_VERSION);
    txCommit(db);
  } catch (e) { txRollback(db); throw e; }
  return counts;
}

/** game_meta as a plain object (counts parsed), or null before the first import. */
export function gameMeta(db) {
  ensureGameTables(db);
  const r = db.prepare("SELECT client_version, extracted_at, method, counts_json, problems_json, notes_json, source_mtime, imported_at, importer_version FROM game_meta WHERE id = 1").get();
  if (!r) return null;
  return { importer_version: r.importer_version ?? null, client_version: r.client_version, extracted_at: r.extracted_at, method: r.method, counts: JSON.parse(r.counts_json || "{}"), problems: JSON.parse(r.problems_json || "[]"), notes: JSON.parse(r.notes_json || "[]"), source_mtime: r.source_mtime, imported_at: r.imported_at };
}

/** Imports when the files are newer than the last import (or nothing was imported yet). Returns counts, or null when up to date / no files. */
export function importGameIfNewer(db, dir, opts = {}) {
  const mtime = gameFilesMtime(dir);
  if (!mtime || !existsSync(join(dir, "items.json"))) return null;
  const meta = gameMeta(db);
  if (meta && meta.source_mtime >= mtime && meta.importer_version === IMPORTER_VERSION && !opts.force) return null;   // same files, same importer: nothing to do
  return importGame(db, dir, opts);
}

/** The declared columns of a game table (from the schema), as a SELECT list; with `as`, each is prefixed by that table alias. */
export function gameCols(db, table, as = "") {
  if (!/^game_[a-z]+$/.test(table)) throw new Error("not a game table: " + table);
  return tableInfo(db, table).map((c) => (as ? as + "." : "") + '"' + c.name + '"').join(", ");
}
