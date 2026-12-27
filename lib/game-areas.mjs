// T112: spawn positions, weapon reach, skill hit areas and hair / face / skin records from the game files (tools/wz), as tables and as wiki pages.
// The tables are made by migration m46 (and by ensureGameTables, IF NOT EXISTS); importGame fills them inside its transaction.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export const AREA_SQL = `
  CREATE TABLE IF NOT EXISTS game_spawns (
    map_id INTEGER NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, x INTEGER, y INTEGER, foothold INTEGER,
    roam_left INTEGER, roam_right INTEGER, mob_time INTEGER, PRIMARY KEY (map_id, seq)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS game_spawns_ref ON game_spawns(kind, ref_id);
  CREATE TABLE IF NOT EXISTS game_weapon_reach (
    weapon TEXT NOT NULL, level_group TEXT NOT NULL, action TEXT NOT NULL, lt_x INTEGER, lt_y INTEGER, rb_x INTEGER, rb_y INTEGER,
    PRIMARY KEY (weapon, level_group, action)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS game_hit_areas (
    source TEXT NOT NULL, skill_id INTEGER NOT NULL, level INTEGER NOT NULL, name TEXT, used_by TEXT, lt_x INTEGER, lt_y INTEGER, rb_x INTEGER, rb_y INTEGER,
    reach INTEGER, values_json TEXT, PRIMARY KEY (source, skill_id, level)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS game_looks (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT, gender TEXT, pools TEXT);
  CREATE INDEX IF NOT EXISTS game_looks_kind ON game_looks(kind, gender);
`;

/** The files of this module, watched for re-import like the other game files. */
export const AREA_FILES = ["life", "reach", "hitareas", "looks"];

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const file = (dir, name) => (existsSync(join(dir, name + ".json")) ? JSON.parse(readFileSync(join(dir, name + ".json"), "utf8")) : null);

/** Replaces the four tables from the files that are present (a missing file leaves its table as it was). Returns row counts. */
export function importAreas(db, dir, skills = [], mobs = []) {
  const counts = {};
  const life = file(dir, "life");
  if (life) {
    db.exec("DELETE FROM game_spawns");
    const ins = db.prepare("INSERT INTO game_spawns (map_id, seq, kind, ref_id, x, y, foothold, roam_left, roam_right, mob_time) VALUES (?,?,?,?,?,?,?,?,?,?)");
    let n = 0;
    for (const [map, { mobs: m = [], npcs = [] }] of Object.entries(life)) {
      let seq = 0;
      for (const [kind, list] of [["mob", m], ["npc", npcs]]) for (const [id, x, y, fh, rx0, rx1, time] of list) {
        ins.run(Number(map), seq++, kind, num(id) ?? 0, num(x), num(y), num(fh), num(rx0), num(rx1), num(time));
        n++;
      }
    }
    counts.spawns = n;
  }
  const reach = file(dir, "reach");
  if (reach) {
    db.exec("DELETE FROM game_weapon_reach");
    const ins = db.prepare("INSERT OR REPLACE INTO game_weapon_reach (weapon, level_group, action, lt_x, lt_y, rb_x, rb_y) VALUES (?,?,?,?,?,?,?)");
    for (const r of reach) ins.run(r.weapon, r.group, r.action, r.lt[0], r.lt[1], r.rb[0], r.rb[1]);
    counts.weapon_reach = reach.length;
  }
  const areas = file(dir, "hitareas");
  if (areas || skills.length) {
    db.exec("DELETE FROM game_hit_areas");
    const ins = db.prepare("INSERT OR REPLACE INTO game_hit_areas (source, skill_id, level, name, used_by, lt_x, lt_y, rb_x, rb_y, reach, values_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    const users = new Map();   // mob skill id -> names of the monsters that cast it
    for (const m of mobs) for (const s of Object.values(m.skills || {})) if (s?.skill != null) (users.get(Number(s.skill)) ?? users.set(Number(s.skill), new Set()).get(Number(s.skill))).add(m.name || String(m.id));
    let n = 0;
    for (const a of areas || []) {
      const used = a.source === "mob" ? [...(users.get(a.id) || [])].sort().slice(0, 12).join(", ") : "";
      ins.run(a.source, a.id, a.level, null, used || null, a.lt?.[0] ?? null, a.lt?.[1] ?? null, a.rb?.[0] ?? null, a.rb?.[1] ?? null, null, JSON.stringify(a.values || {}));
      n++;
    }
    for (const s of skills) for (const [level, v] of Object.entries(s.levels || {})) {
      if (!(v.lt && v.rb) && v.range == null) continue;
      ins.run("player", s.id, num(level), s.name || null, null, v.lt?.x ?? null, v.lt?.y ?? null, v.rb?.x ?? null, v.rb?.y ?? null, num(v.range), null);
      n++;
    }
    counts.hit_areas = n;
  }
  const looks = file(dir, "looks");
  if (looks) {
    db.exec("DELETE FROM game_looks");
    const ins = db.prepare("INSERT OR REPLACE INTO game_looks (id, kind, name, gender, pools) VALUES (?,?,?,?,?)");
    const pools = Object.entries(looks.pools || {}).map(([k, v]) => ({ k, ids: new Set(v) }));
    let n = 0;
    for (const kind of ["hair", "face", "skin"]) for (const r of looks[kind] || []) {
      ins.run(r.id, kind, r.name || null, r.gender ?? null, pools.filter((x) => x.ids.has(r.id)).map((x) => x.k).join(", ") || null);
      n++;
    }
    counts.looks = n;
  }
  return counts;
}

// Wiki pages: column name -> SQL, all from this list (nothing from the request reaches the SQL text; values are bound).
const size = (a, b) => `CASE WHEN ${a} IS NULL THEN NULL ELSE ABS(${b} - ${a}) END`;
const PAGES = {
  spawns: {
    from: "game_spawns s LEFT JOIN game_maps m ON m.id = s.map_id LEFT JOIN game_mobs o ON s.kind = 'mob' AND o.id = s.ref_id LEFT JOIN game_npcs n ON s.kind = 'npc' AND n.id = s.ref_id",
    cols: { kind: "s.kind", name: "COALESCE(o.name, n.name)", level: "o.level", map: "m.name", street: "m.street", map_id: "s.map_id", x: "s.x", y: "s.y", roam_left: "s.roam_left", roam_right: "s.roam_right", mob_time: "s.mob_time" },
    cat: "kind", search: ["name", "map", "street"], sorts: ["name", "level", "map", "kind", "mob_time"], defSort: "map",
  },
  reach: {
    from: "game_weapon_reach",
    cols: { weapon: "weapon", level_group: "level_group", action: "action", width: size("lt_x", "rb_x"), height: size("lt_y", "rb_y"), lt_x: "lt_x", lt_y: "lt_y", rb_x: "rb_x", rb_y: "rb_y" },
    cat: "weapon", search: ["weapon", "action"], sorts: ["weapon", "action", "level_group", "width", "height"], defSort: "weapon",
  },
  hitareas: {
    from: "game_hit_areas",
    cols: { source: "source", skill_id: "skill_id", level: "level", name: "name", used_by: "used_by", reach: "reach", width: size("lt_x", "rb_x"), height: size("lt_y", "rb_y"), lt_x: "lt_x", lt_y: "lt_y", rb_x: "rb_x", rb_y: "rb_y" },
    cat: "source", search: ["name", "used_by", "skill_id"], sorts: ["name", "skill_id", "level", "width", "height", "reach"], defSort: "skill_id",
  },
  looks: {
    from: "game_looks",
    cols: { kind: "kind", id: "id", name: "name", gender: "gender", pools: "pools" },
    cat: "kind", search: ["name", "id", "pools"], sorts: ["id", "name", "kind", "gender"], defSort: "id",
  },
};
export const AREA_PAGES = Object.keys(PAGES);

// Table and column text comes only from PAGES; an unknown name is refused.
const tbl = (page) => { if (!Object.hasOwn(PAGES, page)) throw new Error("no such page: " + page); return PAGES[page].from; };
const ident = (p, name) => { if (!Object.hasOwn(p.cols, name)) throw new Error("no such column: " + name); return p.cols[name]; };

/** { total, sort, dir, categories, rows }: ?q search, ?cat one category, ?sort, ?dir, ?limit (up to 200), ?offset. */
export function areaPage(db, page, q = {}) {
  const p = PAGES[page];
  if (!p) throw new Error("no such page: " + page);
  const terms = [], args = [];
  const needle = String(q.q || "").trim().slice(0, 80).replace(/[%_]/g, "");
  if (needle) { terms.push("(" + p.search.map((k) => `${p.cols[k]} LIKE ?`).join(" OR ") + ")"); args.push(...p.search.map(() => `%${needle}%`)); }
  const cat = String(q.cat || "").slice(0, 40);
  if (cat) { terms.push(`${p.cols[p.cat]} = ?`); args.push(cat); }
  const where = terms.length ? " WHERE " + terms.join(" AND ") : "";
  const sort = p.sorts.includes(String(q.sort)) ? String(q.sort) : p.defSort, dir = q.dir === "desc" ? "DESC" : "ASC";
  const limit = Math.max(1, Math.min(Math.trunc(Number(q.limit)) || 50, 200)), offset = Math.max(0, Math.trunc(Number(q.offset)) || 0);
  const cols = Object.entries(p.cols).map(([k, sql]) => sql + " AS " + k).join(", "), order = ident(p, sort) + " IS NULL, " + ident(p, sort) + " " + dir;
  const rows = db.prepare(`SELECT ${cols} FROM ${tbl(page)}${where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, offset);
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${tbl(page)}${where}`).get(...args).n);
  const categories = db.prepare(`SELECT DISTINCT ${ident(p, p.cat)} AS c FROM ${tbl(page)} ORDER BY c LIMIT 40`).all().map((r) => r.c);
  return { total, sort, dir: dir === "DESC" ? "desc" : "asc", categories, rows: rows.map((r) => ({ ...r })) };
}
