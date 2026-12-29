// Game data API: what the MapleStory Classic client itself holds (data imported by lib/game-import.mjs). Read-only; every answer goes
// through a DTO in lib/game-dto.mjs, never a raw row.
//   /api/game/meta                      client version, extraction time, method, counts (the Wiki's credit block)
//   /api/game/items[?q&kind&cash&prefix&nameless]   /api/game/items/<game id>
//   /api/game/{mobs,npcs,quests,skills,maps,scrolls}[?q&limit&offset]   /api/game/<kind>/<id>
//   /api/game/showcase                  the nameless items and, when data/game/sprites.json exists, the sprites
//   /api/game/range-check               the stat-range rule against the ranges other sites recorded
//   /api/game/health                    rows pointing at missing items, items without a game id
// Icons: /data/icons/game/<game id>.png (served by the hub's /data/ route).
import { existsSync, readFileSync, statSync } from "node:fs";
import { ident, whereSql, oneOf } from "./lib/sql-ident.mjs";
import { memo as hubMemo } from "./lib/memo.mjs";
import { join } from "node:path";
import * as D from "./lib/game-dto.mjs";
import { mobFilters, mobFilterOptions, MOB_SORTS } from "./lib/mob-filters.mjs";
import { plainGameText } from "./lib/game-text.mjs";
import { gameMeta, gameCols } from "./lib/game-import.mjs";
import { orphanCheck } from "./lib/game-link.mjs";
import { rangeCheck } from "./lib/range-check.mjs";
import { ingestSkips } from "./lib/db.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";

const KINDS = {
  mobs: { table: "game_mobs", key: "id", order: "level, name", list: D.mobDto, detail: D.mobDetailDto },
  npcs: { table: "game_npcs", key: "id", order: "name", list: D.npcDto, detail: D.npcDetailDto },
  quests: { table: "game_quests", key: "id", order: "COALESCE(min_level, 0), name", list: D.questDto, detail: D.questDetailDto },
  skills: { table: "game_skills", key: "id", order: "job, id", list: D.skillDto, detail: D.skillDetailDto },
  maps: { table: "game_maps", key: "id", order: "region, street, name", list: D.mapDto, detail: D.mapDetailDto },
  scrolls: { table: "game_scrolls", key: "game_id", order: "target_category, success DESC, name", list: D.scrollDto, detail: D.scrollDetailDto },
};
// names that may be built into SQL here: the tables, keys and ORDER BY texts of KINDS (code-owned)
const KIND_TABLES = ["game_items", ...Object.values(KINDS).map((k) => k.table)], KIND_KEYS = [...new Set(Object.values(KINDS).map((k) => k.key))], KIND_ORDERS = [...Object.values(KINDS).map((k) => k.order), ...Object.values(MOB_SORTS)];
const page = (url) => ({ limit: Math.max(1, Math.min(Math.trunc(Number(url.searchParams.get("limit"))) || 200, 5000)), offset: Math.max(0, Math.trunc(Number(url.searchParams.get("offset"))) || 0) });

// the extracted picture of a skill, monster or NPC (tools/wz writes data/sprites/<kind>/<id>/icon.png); skill folders are zero padded
const SPRITE_PAD = { mobs: 0, npcs: 0, skills: 7 };
const withSprite = (DATA, kind, dto) => {
  if (!(kind in SPRITE_PAD)) return dto;
  const rel = `sprites/${kind}/${String(dto.id).padStart(SPRITE_PAD[kind], "0")}/icon.png`;
  return existsSync(join(DATA, rel)) ? { ...dto, icon: "/data/" + rel } : dto;
};

// names for ids, so a detail page can link without a second call
const namesOf = (db, table, key, ids) => {
  const list = [...new Set(ids.filter((x) => Number.isFinite(Number(x))).map(Number))];
  if (!list.length) return [];
  const rows = db.prepare(`SELECT ${ident(key, KIND_KEYS)} AS id, name FROM ${ident(table, KIND_TABLES)} WHERE ${ident(key, KIND_KEYS)} IN (${list.map(() => "?").join(",")})`).all(...list);
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return list.map((id) => ({ id, name: m.get(id) ?? null }));
};
const hubIdOf = (db, gid) => db.prepare("SELECT id FROM items WHERE game_id = ? ORDER BY id LIMIT 1").get(gid)?.id ?? null;

// drops gathered by players on websites (meowdb cards, osmlib/msea): the client has no drop tables. Monster name -> items.
let dropCache = { at: 0, map: new Map() };
function playerDrops(db) {
  if (Date.now() - dropCache.at < 300e3) return dropCache.map;
  const map = new Map();
  for (const c of db.prepare("SELECT c.item_id AS meowdb_id, c.name, json_extract(c.json, '$.drops') AS d, i.id AS hub_id, i.game_id FROM cards c LEFT JOIN items i ON i.meowdb_id = c.item_id WHERE json_extract(c.json, '$.drops') IS NOT NULL").all()) {
    let drops; try { drops = JSON.parse(c.d); } catch { continue; }
    if (!Array.isArray(drops)) continue;
    for (const x of drops) {
      const k = String(x.monster || "").toLowerCase().trim(); if (!k) continue;
      (map.get(k) || map.set(k, []).get(k)).push({ item: c.name, hub_id: c.hub_id ?? null, game_id: c.game_id ?? null, share: x.share ?? null, seen_in_classic: !!x.active, note: x.active ? null : x.inactive_reason ?? null });
    }
  }
  dropCache = { at: Date.now(), map };
  return map;
}

// pictures for the { id, name } entries of a detail page: the extracted monster or NPC picture
const pictured = (DATA, kind, list) => list.map((x) => (existsSync(join(DATA, "sprites", kind, String(x.id), "icon.png")) ? { ...x, icon: `/data/sprites/${kind}/${x.id}/icon.png` } : x));
const itemEntry = (db, x) => ({ game_id: x.id, count: x.count ?? null, name: namesOf(db, "game_items", "game_id", [x.id])[0]?.name ?? null, hub_id: hubIdOf(db, x.id), icon: db.prepare("SELECT 1 FROM game_items WHERE game_id = ? AND has_icon = 1").get(Number(x.id)) ? D.iconUrl(x.id) : null });

function detailExtras(db, kind, dto, DATA) {
  if (kind === "mobs") {
    dto.maps = namesOf(db, "game_maps", "id", dto.maps);
    dto.drops_player_gathered = { note: "Gathered by players on websites (meowdb cards); the game client holds no drop tables.", items: (playerDrops(db).get(dto.name.toLowerCase()) || []).map((x) => ({ ...x, icon: x.game_id != null ? D.iconUrl(x.game_id) : null })) };
  } else if (kind === "npcs") {
    dto.lines = dto.lines.map((t) => plainGameText(db, t));
    dto.maps = namesOf(db, "game_maps", "id", dto.maps);
    dto.quests = db.prepare("SELECT id, name, start_npc FROM game_quests WHERE start_npc = ? OR end_npc = ? ORDER BY id").all(dto.id, dto.id).map((q) => ({ id: q.id, name: q.name, role: q.start_npc === dto.id ? "starts" : "ends" }));
  } else if (kind === "quests") {
    dto.summary = dto.summary.map((t) => plainGameText(db, t));
    dto.npcs = pictured(DATA, "npcs", namesOf(db, "game_npcs", "id", [dto.start_npc, dto.end_npc]));
    // what the quest takes from you (negative count) is not a reward: it stays under the items it needs
    dto.rewards.items = dto.rewards.items.filter((x) => Number(x.count ?? 1) > 0).map((x) => itemEntry(db, x));
    const need = dto.requirements?.end?.item ? Object.values(dto.requirements.end.item) : [];
    dto.needs_items = need.map((x) => itemEntry(db, x));
    const mobs = dto.requirements?.end?.mob ? Object.values(dto.requirements.end.mob) : [];
    dto.needs_mobs = pictured(DATA, "mobs", mobs.map((x) => ({ id: x.id, count: x.count ?? null, name: namesOf(db, "game_mobs", "id", [x.id])[0]?.name ?? null })));
  } else if (kind === "maps") {
    const counts = new Map(dto.mobs.map((x) => [x.id, x.count]));
    dto.mobs = pictured(DATA, "mobs", namesOf(db, "game_mobs", "id", dto.mobs.map((x) => x.id)).map((x) => ({ ...x, count: counts.get(x.id) ?? null })));
    dto.npcs = pictured(DATA, "npcs", namesOf(db, "game_npcs", "id", dto.npcs));
    const to = new Map(namesOf(db, "game_maps", "id", dto.portals.map((x) => x.to_map)).map((x) => [x.id, x.name]));
    dto.portals = dto.portals.map((x) => ({ ...x, to_name: to.get(Number(x.to_map)) ?? null }));
    // from wz-lab's footholds.json (optional; empty before that extract has been run)
    try { dto.footholds = db.prepare("SELECT fh_id AS id, x1, y1, x2, y2 FROM game_footholds WHERE map_id = ? ORDER BY fh_id").all(dto.id); } catch { dto.footholds = []; }
  } else if (kind === "scrolls") {
    dto.hub_id = hubIdOf(db, dto.game_id);
  }
  return dto;
}

export const gameRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/game/meta", summary: "What the game import holds.", handler: (req, res, c) => {
    const { send, db } = c;
    return send(req, res, 200, D.metaDto(gameMeta(db)));
  } })
  .add({ method: "GET", path: "/api/game/health", summary: "Rows without their game item, and hub items without a game id.", handler: (req, res, c) => {
    const { send, db } = c;
    const unlinked = db.prepare("SELECT id, name FROM items WHERE game_id IS NULL ORDER BY id").all().map((r) => ({ id: r.id, name: r.name }));
    return send(req, res, 200, { orphans: orphanCheck(db), items_without_game_id: unlinked, ingest_skipped_unknown_item: ingestSkips });
  } })
  .add({ method: "GET", path: "/api/game/range-check", summary: "Listed stats outside the game item range.", handler: (req, res, c) => {
    const { send, db } = c;
    return send(req, res, 200, rangeCheck(db));
  } })
  .add({ method: "GET", path: "/api/game/items", summary: "Game items (q, kind, cash, prefix, nameless, full; paged).", handler: (req, res, c) => {
    const { send, db, url } = c;
    const q = (url.searchParams.get("q") || "").trim(), kind = url.searchParams.get("kind"), cash = url.searchParams.get("cash"), prefix = url.searchParams.get("prefix"), { limit, offset } = page(url);
    const where = [], args = [];
    if (q) { where.push("(name LIKE ? OR CAST(game_id AS TEXT) = ?)"); args.push(`%${q}%`, q); }
    if (kind) { where.push("kind = ?"); args.push(kind); }
    if (cash === "1" || cash === "0") { where.push("cash = ?"); args.push(Number(cash)); }
    if (prefix && /^\d{1,7}$/.test(prefix)) { where.push("CAST(game_id AS TEXT) LIKE ?"); args.push(prefix + "%"); }
    if (url.searchParams.get("nameless") === "1") where.push("name = ''");
    const total = db.prepare(`SELECT COUNT(*) AS n FROM game_items ${whereSql(where)}`).get(...args).n;
    const full = url.searchParams.get("full") === "1";
    const rows = db.prepare(`SELECT ${gameCols(db, "game_items", "g")}, (SELECT id FROM items i WHERE i.game_id = g.game_id ORDER BY id LIMIT 1) AS hub_id FROM game_items g ${whereSql(where)} ORDER BY game_id LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return send(req, res, 200, { total, items: rows.map((r) => ({ ...(full ? D.gameItemDetailDto(r) : D.gameItemDto(r)), hub_id: r.hub_id ?? null })) });
  } })
  .add({ method: "GET", path: "/api/game/items/:id(\\d+)", summary: "One game item.", handler: (req, res, c) => {
    const { send, db } = c;
    const r = db.prepare(`SELECT ${gameCols(db, "game_items")} FROM game_items WHERE game_id = ?`).get(Number(c.params.id));
    return r ? send(req, res, 200, { ...D.gameItemDetailDto(r), hub_id: hubIdOf(db, r.game_id) }) : send(req, res, 404, { error: "no such game item" });
  } })
  .add({ method: "GET", path: "/api/game/showcase", summary: "Nameless game items and the sprite list.", handler: (req, res, c) => {
    const { send, db, DATA } = c;
    // built once per game import / sprite file change (the page asked for it on every visit: ~100 ms of queries and a file parse)
    const file = join(DATA, "game", "sprites.json");
    const stamp = () => { let m = 0; try { m = statSync(file).mtimeMs; } catch { /* no sprites file */ } return m + ":" + (db.prepare("SELECT COUNT(*) AS n, MAX(game_id) AS g FROM game_items WHERE name = ''").get().n); };
    const e = hubMemo.get("game-showcase:" + DATA, { ttl: 300000, version: stamp }, () => {
      const hubIds = new Map(db.prepare("SELECT game_id, MIN(id) AS id FROM items WHERE game_id IS NOT NULL GROUP BY game_id").all().map((r) => [r.game_id, r.id]));
      const nameless = db.prepare(`SELECT ${gameCols(db, "game_items")} FROM game_items WHERE name = '' ORDER BY kind, game_id`).all().map((r) => ({ ...D.gameItemDto(r), hub_id: hubIds.get(r.game_id) ?? null }));
      let sprites = { available: false, items: [] };
      if (existsSync(file)) {
        try {
          const j = JSON.parse(readFileSync(file, "utf8"));
          const list = Array.isArray(j) ? j : Array.isArray(j?.sprites) ? j.sprites : Array.isArray(j?.items) ? j.items : Object.entries(j || {}).map(([k, v]) => (v && typeof v === "object" ? { id: k, ...v } : { id: k, value: v }));
          sprites = { available: true, total: list.length, updated: statSync(file).mtime.toISOString(), items: list.slice(0, 2000).map(D.spriteDto) };
        } catch (err) { sprites = { available: false, error: "sprites.json could not be read: " + err.message, items: [] }; }
      }
      return { nameless, sprites };
    });
    return send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } })
  .add({ method: "GET", path: "/api/game/mob-filters", summary: "The values the mob list can be filtered by.", handler: (req, res, c) => {
    const { send, db } = c;
    return send(req, res, 200, mobFilterOptions(db));
  } })
  .add({ method: "GET", path: "/api/game/:kind(mobs|npcs|quests|skills|maps|scrolls)/:id(\\d+)", summary: "One monster, NPC, quest, skill, map or scroll.", handler: (req, res, c) => {
    const { send, db, DATA } = c;
    const k = KINDS[c.params.kind];
      const r = db.prepare(`SELECT ${gameCols(db, k.table)} FROM ${ident(k.table, KIND_TABLES)} WHERE ${ident(k.key, KIND_KEYS)} = ?`).get(Number(c.params.id));
      return r ? send(req, res, 200, detailExtras(db, c.params.kind, withSprite(DATA, c.params.kind, k.detail(r)), DATA)) : send(req, res, 404, { error: "not found" });
  } })
  .add({ method: "GET", path: "/api/game/:kind(mobs|npcs|quests|skills|maps|scrolls)", summary: "Monsters, NPCs, quests, skills, maps or scrolls (q; paged).", handler: (req, res, c) => {
    const { send, db, DATA, url } = c;
    const k = KINDS[c.params.kind];
    const q = (url.searchParams.get("q") || "").trim(), { limit, offset } = page(url);
    const where = q ? [`name LIKE ? OR CAST(${ident(k.key, KIND_KEYS)} AS TEXT) = ?`] : [], args = q ? [`%${q}%`, q] : [];
    let order = k.order;
    if (c.params.kind === "mobs") { const f = mobFilters(url.searchParams); where.push(...f.where); args.push(...f.args); order = f.order; }
    const total = db.prepare(`SELECT COUNT(*) AS n FROM ${ident(k.table, KIND_TABLES)} ${whereSql(where)}`).get(...args).n;
    const rows = db.prepare(`SELECT ${gameCols(db, k.table)} FROM ${ident(k.table, KIND_TABLES)} ${whereSql(where)} ORDER BY ${oneOf(order, KIND_ORDERS)} LIMIT ? OFFSET ?`).all(...args, limit, offset);
    let items = rows.map((r) => withSprite(DATA, c.params.kind, k.list(r)));
    if (c.params.kind === "quests") {   // NPC names instead of bare ids
      const npc = new Map(namesOf(db, "game_npcs", "id", items.flatMap((x) => [x.start_npc, x.end_npc])).map((x) => [x.id, x.name]));
      items = items.map((x) => ({ ...x, start_name: npc.get(x.start_npc) ?? null, end_name: npc.get(x.end_npc) ?? null }));
    }
    return send(req, res, 200, { total, items });
  } });

export async function routeGame(req, res, p, url, { db, DATA, send }) {
  if (req.method !== "GET" || !p.startsWith("/api/game/")) return null;
  try { db.prepare("SELECT 1 FROM game_meta LIMIT 1").get(); } catch { return send(req, res, 503, { error: "game data not imported yet (node scripts/import-game.mjs)" }); }
  if (await gameRoutes.dispatch(req, res, p, { db, DATA, send, url })) return true;
  return send(req, res, 404, { error: "not found" });
}
