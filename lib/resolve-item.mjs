// C4: one item, one id. The canonical id of an item is the GAME id (the client's own number). The hub's items.id stays what it is
// (a cozy.markets id, a game id or 100,000,000 + game id), so nothing that points at it moves; this layer maps every source's id to the game id
// and records where each field came from:
//   item_canon    one row per hub item: canon_id (the game id) and a state: resolved | ambiguous | unresolved (never guessed, never dropped)
//   item_sources  one row per (source, source id): cozy.markets, meowdb.com, game, meso.watch, classicrank, kerning.gg, msclassicfashion.com, nx-catalog, scroll-lab
//   item_lineage  one row per (item, field): which source the value came from
// planIdentity() only reads (the dry run); applyIdentity() writes the plan in one transaction. Neither deletes or merges an item row.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gameName } from "./game-ids.mjs";
import { aliasKey, ensureAliases, addAlias } from "./aliases.mjs";

export const CANON_STATES = ["resolved", "ambiguous", "unresolved"];
/** Sites whose ids ARE game ids (item_ids.site_id / external_ids.ext_id). */
export const GAME_ID_SITES = ["game", "meso.watch", "classicrank", "kerning.gg", "msclassicfashion.com"];
const COZY_MAX = 5_000_000;   // hub numbers from 5,000,000 up are the hub's own (lib/item-index.mjs relinkToCozyIds); ids below are cozy.markets/meowdb ids
const ID_OFFSET = 100_000_000;

const rows = (db, sql, ...a) => { try { return db.prepare(sql).all(...a); } catch { return []; } };   // a table that is not there yet is "no evidence"
const hasTable = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

/** "male" or "female" when the name or a known spelling says so ("Cloth Vest (Male)", "(F)"), else null. */
export function genderHint(...names) {
  const found = new Set();
  for (const n of names) {
    const s = String(n ?? "");
    if (/\b(female|woman|women|girl)\b|\(\s*f\s*\)/i.test(s)) found.add("female");
    if (/\b(male|man|men|boy)\b|\(\s*m\s*\)/i.test(s) && !/\bfemale\b/i.test(s)) found.add("male");
  }
  return found.size === 1 ? [...found][0] : null;
}

/** Reads the optional inputs that live outside the database: NX catalog items and the owner's corrections. */
export function loadIdentityInputs(dataDir) {
  const read = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; } };
  const cat = read(join(dataDir, "cash-portfolio-market", "catalog.json"));
  const nx = Array.isArray(cat?.items) ? cat.items.filter((i) => i && i.name).map((i) => ({ name: String(i.name), code: i.code != null ? String(i.code) : null })) : [];
  const ov = read(join(dataDir, "knowledge", "item-identity.json"));   // { "<hub item id>": <game id> }: the owner's own decisions, they win
  const overrides = {};
  if (ov && typeof ov === "object") for (const [k, v] of Object.entries(ov)) if (Number.isInteger(Number(k)) && Number.isInteger(Number(v))) overrides[Number(k)] = Number(v);
  return { nx, overrides };
}

/**
 * What the identity layer would be, without writing anything.
 * @param {any} db
 * @param {{ nx?: { name: string, code: string | null }[], overrides?: Record<number, number> }} [inputs]
 */
export function planIdentity(db, { nx = [], overrides = {} } = {}) {
  const items = rows(db, "SELECT id, name, game_id, meowdb_id, source, category, site_category, site_sub, icon_url, icon_source, level FROM items ORDER BY id");
  const haveGame = hasTable(db, "game_items");
  const game = new Map(), byName = new Map(), byAlias = new Map();
  if (haveGame) {
    for (const g of rows(db, "SELECT game_id, name, gender, slot, cash, req_level FROM game_items WHERE name <> '' ORDER BY game_id")) {
      game.set(g.game_id, g);
      const push = (map, k) => { if (!k) return; const l = map.get(k) || []; l.push(g.game_id); map.set(k, l); };
      push(byName, gameName(g.name).toLowerCase()); push(byAlias, aliasKey(g.name));
    }
  }
  const siteIds = new Map();   // hub item -> Set of game ids that game-id sites hold for it
  for (const r of rows(db, "SELECT item_id, site, site_id FROM item_ids")) {
    if (!GAME_ID_SITES.includes(r.site)) continue;
    const n = Number(r.site_id); if (!Number.isInteger(n) || n <= 0) continue;
    (siteIds.get(r.item_id) || siteIds.set(r.item_id, new Set()).get(r.item_id)).add(n);
  }
  const aliasesOf = new Map();
  for (const r of rows(db, "SELECT item_id, alias FROM item_aliases")) (aliasesOf.get(r.item_id) || aliasesOf.set(r.item_id, []).get(r.item_id)).push(r.alias);

  const canon = new Map();   // item id -> { canon_id, state, how, reason, candidates }
  const claim = new Map();   // game id -> item id
  const preClaimed = new Set();   // game ids held through items.game_id before any name step (the existing link pass decided those)
  const set = (it, c) => { canon.set(it.id, { item_id: it.id, canon_id: null, how: null, reason: null, candidates: [], ...c }); if (c.canon_id != null) claim.set(c.canon_id, it.id); };

  // 1) items that already hold a game id (the existing link pass, lib/game-ids.mjs, decided it): the first holder keeps it
  for (const it of items) {
    if (it.game_id == null) continue;
    if (claim.has(it.game_id)) { set(it, { state: "ambiguous", reason: `game id ${it.game_id} is already held by item ${claim.get(it.game_id)}`, candidates: [it.game_id] }); continue; }
    set(it, { canon_id: it.game_id, state: "resolved", how: haveGame && !game.has(it.game_id) ? "items.game_id (id not in this client)" : "items.game_id" });
    preClaimed.add(it.game_id);
  }
  // 2) the others: owner correction, then the sites' own game ids, then the name; every step must name exactly one game item
  for (const it of items) {
    if (canon.has(it.id)) continue;
    const take = (g, how) => {
      if (claim.has(g) && claim.get(g) !== it.id) return set(it, { state: "ambiguous", reason: `game id ${g} is already held by item ${claim.get(g)}`, candidates: [g] });
      return set(it, { canon_id: g, state: "resolved", how });
    };
    const ov = overrides[it.id];
    if (ov != null) { if (!haveGame || game.has(ov)) { take(ov, "owner correction"); continue; } }
    const fromSites = siteIds.get(it.id);
    if (fromSites?.size === 1) { take([...fromSites][0], "site game id"); continue; }
    if (fromSites && fromSites.size > 1) { set(it, { state: "ambiguous", reason: "sites disagree on the game id", candidates: [...fromSites].sort((a, b) => a - b) }); continue; }
    if (!haveGame) { set(it, { state: "unresolved", reason: "no game data in this database" }); continue; }
    const spell = [it.name, ...(aliasesOf.get(it.id) || [])];
    let cands = byName.get(gameName(it.name).toLowerCase()) || [], how = "game name";
    if (!cands.length) {
      const set2 = new Set(); for (const s of spell) for (const g of byAlias.get(aliasKey(s)) || []) set2.add(g);
      if (!set2.size) for (const s of spell) for (const g of byAlias.get(aliasKey(s.replace(/\(\s*[mf]\s*\)|\b(fe)?male\b/gi, " "))) || []) set2.add(g);   // "Vest (Female)" is the game's "Vest"
      cands = [...set2]; how = "game name (alias key)";
    }
    if (!cands.length) { set(it, { state: "unresolved", reason: "no game item has this name" }); continue; }
    if (cands.length > 1) {
      // narrow only on evidence: a gender word in the name, then the cash flag, then the level; anything left over stays ambiguous
      const g1 = genderHint(...spell);
      let left = cands, step = how;
      if (g1) { const f = left.filter((g) => game.get(g).gender === g1); if (f.length) { left = f; step = "gender in the name"; } }
      if (left.length > 1 && it.site_category) { const wantCash = it.site_category === "Cash" ? 1 : 0; const f = left.filter((g) => Number(game.get(g).cash) === wantCash); if (f.length && f.length < left.length) { left = f; step += " + cash flag"; } }
      if (left.length > 1 && it.level != null) { const f = left.filter((g) => game.get(g).req_level === it.level); if (f.length && f.length < left.length) { left = f; step += " + level"; } }
      // the gender param of the game items: one twin is already held (by an item that carries its game id), so the other hub item of this name is the other gender
      if (left.length === 2 && left.filter((g) => preClaimed.has(g)).length === 1 && new Set(left.map((g) => game.get(g).gender)).size === 2 && left.every((g) => ["male", "female"].includes(game.get(g).gender))) {
        left = left.filter((g) => !preClaimed.has(g)); step += " + other gender twin already held";
      }
      if (left.length === 1) { take(left[0], step); continue; }
      const genders = new Set(left.map((g) => game.get(g).gender));
      set(it, { state: "ambiguous", reason: genders.has("male") && genders.has("female") ? "male/female twins: nothing says which" : "several game items share this name", candidates: left });
      continue;
    }
    take(cands[0], how);
  }

  // item sources: every id any source uses for the item, tied to the item and (when known) its game id
  const sources = new Map(), sourceConflicts = [];
  const addSource = (source, sourceId, itemId, name, how) => {
    const k = `${source}\u0000${sourceId}`;
    const prev = sources.get(k);
    if (prev) { if (prev.item_id !== itemId) sourceConflicts.push({ source, source_id: String(sourceId), kept: prev.item_id, other: itemId }); return; }
    sources.set(k, { source, source_id: String(sourceId), item_id: itemId, canon_id: canon.get(itemId)?.canon_id ?? null, name: name ?? null, how });
  };
  const hubOfGame = (g) => claim.get(g) ?? null;
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const it of items) {
    if (it.source !== "game" && it.id < COZY_MAX) addSource("cozy.markets", it.id, it.id, it.name, "hub id is the cozy.markets id");
    if (it.meowdb_id != null) addSource("meowdb.com", it.meowdb_id, it.id, it.name, "items.meowdb_id");
    const c = canon.get(it.id);
    if (c?.canon_id != null) addSource("game", c.canon_id, it.id, game.get(c.canon_id)?.name ?? it.name, c.how);
  }
  for (const r of rows(db, "SELECT item_id, site, site_id, name FROM item_ids ORDER BY site, site_id")) if (byId.has(r.item_id)) addSource(r.site, r.site_id, r.item_id, r.name, "item_ids");
  for (const r of rows(db, "SELECT source, ext_id, name FROM external_ids ORDER BY source, ext_id")) {
    if (!GAME_ID_SITES.includes(r.source)) continue;
    const g = Number(r.ext_id), h = Number.isInteger(g) ? hubOfGame(g) : null;
    if (h != null) addSource(r.source, r.ext_id, h, r.name, "external_ids by game id");
  }
  const nxUnmatched = [];
  for (const n of nx) {
    const code = n.code != null ? Number(n.code) : NaN;
    let h = Number.isInteger(code) ? hubOfGame(code) : null, how = "nx catalog code = game id";
    if (h == null) {   // no code, or a code no item holds: the name must name exactly one hub item, else it is reported, never guessed
      const same = items.filter((i) => gameName(i.name).toLowerCase() === gameName(n.name).toLowerCase());
      if (same.length === 1) { h = same[0].id; how = "nx catalog name"; }
    }
    if (h == null) nxUnmatched.push({ name: n.name, code: n.code }); else addSource("nx-catalog", n.code ?? n.name, h, n.name, how);
  }
  for (const r of rows(db, "SELECT game_id, name FROM game_scrolls ORDER BY game_id")) { const h = hubOfGame(r.game_id); if (h != null) addSource("scroll-lab", r.game_id, h, r.name, "game_scrolls by game id"); }

  // lineage: where each field of the item came from
  const lineage = [];
  for (const it of items) {
    const c = canon.get(it.id), g = c?.canon_id != null ? game.get(c.canon_id) : null;
    if (c?.canon_id != null) lineage.push({ item_id: it.id, field: "game_id", source: c.how.startsWith("owner") ? "owner" : "game client", detail: c.how });
    const nameSrc = g && gameName(g.name) === gameName(it.name) ? "game client" : (it.source || "unknown");
    lineage.push({ item_id: it.id, field: "name", source: nameSrc, detail: g && nameSrc !== "game client" ? `game name: ${g.name}` : null });
    if (it.site_category) lineage.push({ item_id: it.id, field: "category", source: it.site_sub ? "meowdb.com" : (it.source || "unknown"), detail: [it.site_category, it.site_sub].filter(Boolean).join(" > ") });
    if (it.icon_url) lineage.push({ item_id: it.id, field: "icon", source: it.icon_source || it.source || "unknown", detail: null });
    if (it.level != null) lineage.push({ item_id: it.id, field: "level", source: g?.req_level === it.level ? "game client" : "meowdb.com", detail: null });
  }

  const list = [...canon.values()];
  const by = (state) => list.filter((c) => c.state === state);
  const pair = (c) => ({ item_id: c.item_id, name: byId.get(c.item_id)?.name ?? null, reason: c.reason, candidates: c.candidates.map((g) => ({ game_id: g, name: game.get(g)?.name ?? null, gender: game.get(g)?.gender ?? null })) });
  const howCounts = {}; for (const c of by("resolved")) howCounts[c.how] = (howCounts[c.how] || 0) + 1;
  // items that would collapse into one record: two hub items whose name spells the same game item and neither holds the id the other would take
  const sameGame = new Map();
  for (const c of list) if (c.canon_id == null && c.candidates.length === 1) (sameGame.get(c.candidates[0]) || sameGame.set(c.candidates[0], []).get(c.candidates[0])).push(c.item_id);
  const report = {
    items: items.length, game_items: game.size,
    resolved: by("resolved").length, ambiguous: by("ambiguous").length, unresolved: by("unresolved").length,
    resolved_by: howCounts,
    male_female_ambiguous: by("ambiguous").filter((c) => /male\/female/.test(c.reason)).map(pair),
    other_ambiguous: by("ambiguous").filter((c) => !/male\/female/.test(c.reason)).slice(0, 50).map(pair),
    unresolved_sample: by("unresolved").slice(0, 50).map((c) => ({ item_id: c.item_id, name: byId.get(c.item_id)?.name ?? null, reason: c.reason })),
    sources: Object.fromEntries([...sources.values()].reduce((m, s) => m.set(s.source, (m.get(s.source) || 0) + 1), new Map())),
    source_conflicts: sourceConflicts.slice(0, 50), source_conflicts_total: sourceConflicts.length,
    nx_unmatched: nxUnmatched.slice(0, 50), nx_unmatched_total: nxUnmatched.length,
    would_merge: [...sameGame].filter(([, v]) => v.length > 1).map(([g, v]) => ({ game_id: g, items: v })),
    writes_to_items: 0,
  };
  return { canon: list, sources: [...sources.values()], lineage, report, game };
}

/** Writes a plan: the three tables are rebuilt from it in one transaction (they are derived, so a rerun gives the same rows). Items are never touched. */
export function applyIdentity(db, plan, { now = new Date().toISOString() } = {}) {
  ensureAliases(db);
  const own = db.isTransaction ?? false;
  if (!own) db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM item_canon; DELETE FROM item_sources; DELETE FROM item_lineage;");
    const c = db.prepare("INSERT INTO item_canon (item_id, canon_id, state, how, reason, candidates_json, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const r of plan.canon) c.run(r.item_id, r.canon_id, r.state, r.how, r.reason, r.candidates.length ? JSON.stringify(r.candidates) : null, now);
    const s = db.prepare("INSERT INTO item_sources (source, source_id, item_id, canon_id, name, how, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const r of plan.sources) s.run(r.source, r.source_id, r.item_id, r.canon_id, r.name, r.how, now);
    const l = db.prepare("INSERT INTO item_lineage (item_id, field, source, detail, noted_at) VALUES (?, ?, ?, ?, ?)");
    for (const r of plan.lineage) l.run(r.item_id, r.field, r.source, r.detail, now);
    // the game's own spelling is remembered as an alias when the hub's name differs, so a capture by either name lands on the item
    for (const r of plan.canon) {
      if (r.canon_id == null) continue;
      const gn = plan.game.get(r.canon_id)?.name;
      if (gn) addAlias(db, r.item_id, gn, "game");
    }
    if (!own) db.exec("COMMIT");
  } catch (e) { if (!own) db.exec("ROLLBACK"); throw e; }
  return { canon: plan.canon.length, sources: plan.sources.length, lineage: plan.lineage.length };
}

/** Plan and write in one go (hub start, import script). */
export function refreshIdentity(db, dataDir, opts = {}) {
  if (!hasTable(db, "item_canon")) return null;
  const plan = planIdentity(db, dataDir ? loadIdentityInputs(dataDir) : {});
  return { ...applyIdentity(db, plan, opts), report: plan.report };
}

// ---- readers ----

/** The game id of a hub item, from the canonical layer (falls back to items.game_id before the layer is filled). */
export function canonIdOf(db, itemId) {
  const r = rows(db, "SELECT canon_id FROM item_canon WHERE item_id = ?", itemId)[0];
  if (r) return r.canon_id;
  return rows(db, "SELECT game_id FROM items WHERE id = ?", itemId)[0]?.game_id ?? null;
}

/** The hub item behind a canonical (game) id, or null. */
export function itemOfCanon(db, canonId) {
  const r = rows(db, "SELECT item_id FROM item_canon WHERE canon_id = ?", Number(canonId))[0];
  return r ? r.item_id : null;
}

/** The hub item for a source's own id ("cozy.markets", "42"), or null. */
export function itemOfSource(db, source, sourceId) {
  const r = rows(db, "SELECT item_id FROM item_sources WHERE source = ? AND source_id = ?", String(source), String(sourceId))[0];
  return r ? r.item_id : null;
}

/** What the layer says about one item: { canon_id, state, how, reason, candidates, sources, lineage }, or null before the layer exists. */
export function identityOf(db, itemId) {
  const c = rows(db, "SELECT canon_id, state, how, reason, candidates_json FROM item_canon WHERE item_id = ?", itemId)[0];
  if (!c) return null;
  let candidates = []; try { candidates = c.candidates_json ? JSON.parse(c.candidates_json) : []; } catch { /* unreadable list: none */ }
  return {
    canon_id: c.canon_id, state: c.state, how: c.how, reason: c.reason, candidates,
    sources: rows(db, "SELECT source, source_id, name, how FROM item_sources WHERE item_id = ? ORDER BY source, source_id", itemId),
    lineage: rows(db, "SELECT field, source, detail FROM item_lineage WHERE item_id = ? ORDER BY field", itemId),
  };
}

/** The items nobody could place yet: [{ item_id, name, state, reason, candidates }], paged and capped. */
export function unresolvedQueue(db, { limit = 100, offset = 0 } = {}) {
  const lim = Math.max(1, Math.min(Math.trunc(limit) || 100, 500)), off = Math.max(0, Math.trunc(offset) || 0);
  return rows(db, `SELECT c.item_id, i.name, c.state, c.reason, c.candidates_json FROM item_canon c JOIN items i ON i.id = c.item_id
    WHERE c.state <> 'resolved' ORDER BY c.state, c.item_id LIMIT ? OFFSET ?`, lim, off).map((r) => ({ item_id: r.item_id, name: r.name, state: r.state, reason: r.reason, candidates: r.candidates_json ? JSON.parse(r.candidates_json) : [] }));
}

export { ID_OFFSET };
