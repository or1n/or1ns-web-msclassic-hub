import { byAge, meowdbReadAt } from "./lib/crate-queue.mjs";
import { BODY } from "./lib/body-shapes.mjs";
import { DAILY_UPSERT } from "./lib/facts.mjs";
import { dailyProblem } from "./lib/price-check.mjs";
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { txBegin, txCommit, txRollback } from "./lib/sql.mjs";
import { MESO_SOURCE } from "./lib/meso-source.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { fileMesoWatchSold } from "./lib/ingest-mesowatch.mjs";
import { fileMesoWatchList, fileMesoWatchRecent, putLiveListings } from "./lib/mesowatch-market.mjs";
import { itemByMeowdbId, fileApiAnswer } from "./lib/meowdb-market.mjs";
import { normalize as normalizeLayout, arrange as arrangeLayout } from "../maple-watch/formulas/vitals-layout.mjs";
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseItemCard } from "./lib/item-card.mjs";
import { evaluateRules } from "./lib/rules.mjs";
import { readCatalog } from "./routes-catalog.mjs";
import { upsertItemStats } from "./lib/db.mjs";
import { skillBuild, skillDurations } from "./lib/skill-build.mjs";
import { findItem, addAlias, ensureAliases, rebuildAliases } from "./lib/aliases.mjs";
import { gameSkillCatalog } from "./lib/game-skills.mjs";
import { buffCatalog } from "./lib/buff-catalog.mjs";
import { isPng } from "./routes-market-lib.mjs";
import { json, writeJson, loadScans, NAME_ALIAS, applyCard, STATIC_GET, jsonObj, SKILL_LIMIT, filesVersion } from "./routes-data-lib.mjs";
import { memo as hubMemo } from "./lib/memo.mjs";
import { dataGetRoutes } from "./routes-data-ref.mjs";
import { keepLegacyBody, noBody } from "./lib/legacy-body.mjs";
import { liveRoutes, routeLive } from "../maple-watch/routes-live.mjs";
export * from "./routes-data-lib.mjs";
export { dataGetRoutes };

/** Reference and design routes on the route table (size limit, body check and the generated API docs come with it). */
export const dataRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/rules", summary: "The saved alert rules.", handler: async (req, res, c) => c.send(req, res, 200, await json(join(c.DATA, "rules", "rules.json"), { rules: [] })) })
  .add({ method: "POST", path: "/api/rules", summary: "Save the alert rules: { rules: [...] }.", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.rules) ? { ok: true, value: v } : { ok: false, error: "expected { rules: [...] }" }), handler: async (req, res, c) => { const rules = /** @type {any} */ (c.body).rules; await writeJson(join(c.DATA, "rules", "rules.json"), { rules }); c.send(req, res, 200, { ok: true, count: rules.length }); } })
  .add({ method: "GET", path: "/api/skills", summary: "The full skill catalog of the Classic world (3rd and 4th job are parked until the game has them).", handler: async (req, res, c) => {
    const j = gameSkillCatalog(c.DATA);
    c.send(req, res, 200, { ...j, count: j.skills.length });
  } })
  .add({ method: "GET", path: "/api/buffs/catalog", summary: "Every timed buff (skill id, name, job, durations, picture) and the frame and shade pictures Maple Watch and MWatch recognise from.", handler: async (req, res, c) => c.send(req, res, 200, await buffCatalog(c.DATA)) })
  .add({ method: "GET", path: "/api/skill-durations", summary: "Buff seconds per skill level, by skill name, from the game files.", handler: async (req, res, c) => c.send(req, res, 200, { skills: await skillDurations(c.DATA) }) })
  .add({ method: "GET", path: "/api/skill-build", summary: "One character's skills: ?job= and ?level= give the job line, SP per job, max levels and buff lengths.", handler: async (req, res, c) => { const q = new URL(req.url, "http://x").searchParams; c.send(req, res, 200, await skillBuild(c.DATA, { job: q.get("job"), level: q.get("level") })); } })
  .add({ method: "POST", path: "/api/skills", summary: "File the skill catalog from meowdb: { skills: [...] } (up to 2000).", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.skills) && v.skills.length ? { ok: true, value: v } : { ok: false, error: "skills (a list) required" }), handler: async (req, res, c) => {
    const body = /** @type {any} */ (c.body);
    const skills = body.skills.slice(0, 2000).map((x) => ({ name: String(x.name || "").slice(0, 80), job: String(x.job || "").slice(0, 40), rank: String(x.rank || "").slice(0, 20), max_level: Number(x.max_level) || null, cooldown: x.cooldown ? String(x.cooldown).slice(0, 40) : null, duration: x.duration ? String(x.duration).slice(0, 60) : null, description: String(x.description || "").slice(0, 600), prerequisite: x.prerequisite ? String(x.prerequisite).slice(0, 200) : null, icon_url: x.icon_url ? String(x.icon_url).slice(0, 300) : null, source_url: x.source_url ? String(x.source_url).slice(0, 200) : null, source: "meowdb.com" }));
    const out = { updated_at: new Date().toISOString(), source: "https://meowdb.com/msclassic/skills", count: skills.length, skills };
    await mkdir(join(c.DATA, "reference"), { recursive: true });
    await writeFile(join(c.DATA, "reference", "skills-catalog.json"), JSON.stringify(out, null, 1));
    c.send(req, res, 200, { ok: true, count: skills.length });
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/nx-teach", body: BODY["/api/nx-teach"], summary: "a recording's own notes (the map-change recorder: brightness and match scores per look) next to its pictures NX reader: an icon you named after it was not recognised (its picture and how the matching ", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const body = c.body; if (!body?.name) return send(req, res, 400, { error: "name required" });
      const dir = join(DATA, "nx-teach"); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${Date.now()}-${String(body.name).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}.json`), JSON.stringify(body));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/meowdb/api-capture", body: BODY["/api/meowdb/api-capture"], summary: "The JSON behind meowdb's price charts: the daily history (asking prices as 'meowdb', sold prices as 'meowdb-sold') and the market summary are filed straight into the database (daily_prices, meowdb_mar", handler: async (req, res, c) => {
    const { send, db } = c;
      const body = c.body, d = body.json;
      if (!db || !d || typeof d !== "object") return send(req, res, 200, { ok: true, filed: 0, item_found: false });
      if (body.world && !/windia/i.test(String(body.world))) return send(req, res, 200, { ok: true, skipped: "world is not Windia" });
      const nm = String(body.name || "").trim() || (db.prepare("SELECT name FROM external_ids WHERE source = 'meowdb' AND ext_id = ?").get(String(d.itemId)) || {}).name || (db.prepare("SELECT name FROM cards WHERE item_id = ?").get(d.itemId) || {}).name;
      const item = (d.itemId && itemByMeowdbId(db, d.itemId)) || (nm ? findItem(db, nm) : null);   // by id, else by name or any known spelling of it
      if (item && nm) addAlias(db, item.id, nm, "meowdb");
      const r = fileApiAnswer(db, body, item?.id);
      return send(req, res, 200, { ok: true, kind: r.kind, filed: r.filed, item_found: !!item });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/mesowatch/item", body: BODY["/api/mesowatch/item"], summary: "The write routes for crafting, NPC shops, looks, the item index and fashion were removed: nothing posted to them (lib/direct-ingest.mjs files them from the direct readers). One item from meso.watch, r", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      const gid = Number(String(b.id || "").split(":").pop()); const item = gid ? db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1").get(gid) : null;
      if (!item) return send(req, res, 200, { ok: true, matched: false });
      const at = new Date().toISOString(); let days = 0, listings = 0;
      if (Array.isArray(b.history)) { const put = db.prepare(DAILY_UPSERT); txBegin(db); try { for (const h of b.history) { if (h.date && !dailyProblem({ day: String(h.date).slice(0, 10), median: h.median })) { put.run(item.id, String(h.date).slice(0, 10), MESO_SOURCE, h.median, h.low ?? null, h.high ?? null, h.sold ?? null, at); days++; } } txCommit(db); } catch (e) { txRollback(db); throw e; } }
      if (Array.isArray(b.rows) && b.rows.length) { listings = putLiveListings(db, item.id, "meso.watch live", b.rows.filter((x) => x && x.price > 0).map((x) => ({ price: Math.round(x.price), qty: x.qty, channel: x.channel, room: x.room, seller: typeof x.seller === "string" ? x.seller.slice(0, 40) : null, map: typeof x.map === "string" ? x.map.slice(0, 80) : null, seen: typeof x.seen === "string" ? x.seen.slice(0, 40) : null })), at, true); }
      return send(req, res, 200, { ok: true, matched: true, item_id: item.id, days, listings });
  } })
  .add({ method: "POST", limit: 4 * 1024 * 1024, path: "/api/mesowatch/recent", body: BODY["/api/mesowatch/recent"], summary: "The meso.watch recent-listings feed: { rows: [{ id: \"basil:<game id>\", price, qty, seller, map, room, channel, seen }] } (up to 5000), filed as one scan of listings per known item.", handler: async (req, res, c) => c.send(req, res, 200, fileMesoWatchRecent(c.db, c.body)) })
  .add({ method: "POST", limit: 1024, path: "/api/fix-categories", body: BODY["/api/fix-categories"], summary: "Read /api/fix-categories", handler: async (req, res, c) => {
    const { send, db } = c;
      let n = 0; for (const r of db.prepare("SELECT json FROM cards").all()) { try { applyCard(db, JSON.parse(r.json)); n++; } catch { /* skip */ } }
      const { sortUnsorted } = await import("./lib/sort-other.mjs"); const sorted = sortUnsorted(db);
      return send(req, res, 200, { ok: true, cards: n, sorted, uncategorised: db.prepare("SELECT COUNT(*) AS n FROM items WHERE COALESCE(site_sub,'') IN ('','Other')").get().n });
  } })
  .add({ method: "POST", limit: 8 * 1024 * 1024, path: "/api/meowdb/card", body: BODY["/api/meowdb/card"], summary: "Read /api/meowdb/card", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const body = c.body;
      /** @type {any} */
      const card = parseItemCard(body.html, { url: body.url || null, capturedAt: new Date().toISOString() });
      if (!card.item_id) return send(req, res, 400, { error: "could not find the item number on the card" });
      // meowdb asks for permission and credit before its data is used. Stored with that status until you confirm.
      card.permission_status = "unconfirmed: ask meowdb.com before use, and credit meowdb";
      await writeJson(join(DATA, "reference", "meowdb", `item-${card.item_id}.json`), card);
      if (db) {
        db.prepare("INSERT OR REPLACE INTO cards (item_id, name, json, source_url, captured_at, permission_status) VALUES (?, ?, ?, ?, ?, ?)")
          .run(card.item_id, card.name, JSON.stringify(card), card.source_url, card.captured_at, card.permission_status);
        // Requirements and stats by name: the same item has a different id on every site.
        const stats = {};
        for (const [k, v] of Object.entries(card.requirements || {})) if (v !== null && v !== undefined) stats[`req_${k}`] = typeof v === "number" ? v : { value: null, raw: String(v) };
        for (const [k, v] of Object.entries(card.stats || {})) stats[k] = { value: v.value, raw: v.raw };
        if (card.category) stats.category_meowdb = { value: null, raw: [card.category, card.subtype].filter(Boolean).join(" / ") };
        // one item gets the card: the only one of that name, else the one already linked to it, else the one of the card's sub category. An id already set is kept.
        const same = db.prepare("SELECT id, meowdb_id, site_sub FROM items WHERE LOWER(name) = LOWER(?)").all(card.name || "");
        const only = (list) => (list.length === 1 ? list[0].id : null);
        const pick = only(same) ?? only(same.filter((x) => x.meowdb_id === card.item_id)) ?? only(same.filter((x) => String(x.site_sub ?? "").toLowerCase() === String(card.subtype || "").toLowerCase()));
        if (card.name) upsertItemStats(db, { name: card.name, source: "meowdb.com", status: card.permission_status, capturedAt: card.captured_at, stats, itemId: pick });
        if (card.name && pick != null) db.prepare("UPDATE items SET meowdb_id = COALESCE(meowdb_id, ?), icon_source = COALESCE(icon_source, ?) WHERE id = ?").run(card.item_id, card.icon_url ?? null, pick);
        applyCard(db, card);
      }
      return send(req, res, 200, { ok: true, item_id: card.item_id, name: card.name, missing: card.missing });
  } });
// Moved POST routes that take no body, for keepLegacyBody.
/** @type {Array<[string | RegExp, number]>} */
const MOVED = [["/api/aliases/rebuild", 0]];

dataGetRoutes
  .add({ method: "GET", path: "/api/alerts", summary: "The alerts the saved rules raise on the latest scans.", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
    // the rules look at the age of a scan in minutes, so the answer may be 30 s old
    const e = await hubMemo.getAsync("alerts|" + DATA, { ttl: 30000, version: () => filesVersion(db, DATA) }, async () => evaluateRules((await json(join(DATA, "rules", "rules.json"), { rules: [] })).rules, await loadScans(DATA), (await readCatalog(DATA)).items));
    return send(req, res, 200, e.text, "application/json; charset=utf-8", e.pre);
  } })
  .add({ method: "GET", path: "/api/reference/:source([a-zA-Z0-9.-]+)/:page([a-zA-Z0-9-]+)", summary: "One saved reference page.", handler: async (req, res, c) => {
    try { return c.send(req, res, 200, JSON.parse(await readFile(join(c.DATA, "reference", c.params.source, "pages", c.params.page + ".json"), "utf8"))); } catch { return c.send(req, res, 404, { error: "no such reference page" }); }
  } });
for (const [path, file] of [["/api/fashion", "fashion-releases.json"], ["/api/fashion-items", "fashion-items.json"]]) {
  dataGetRoutes.add({ method: "GET", path, summary: path === "/api/fashion" ? "Fashion releases read from msclassicfashion." : "Fashion items read from msclassicfashion.", handler: async (req, res, c) => {
    const j = await json(join(c.DATA, "reference", file), null);
    return c.send(req, res, j ? 200 : 404, j || { error: "no msclassicfashion data yet: open msclassicfashion.com/en/mystery with the extension" });
  } });
}
dataGetRoutes
  // The meowdb pages of one crate's items, for the extension to walk (one crate at a time keeps it small).
  .add({ method: "GET", path: "/api/crate-queue", summary: "The crates to read, or with ?i= the meowdb pages of one crate, stale ones first.", handler: async (req, res, ctx) => {
    const { send, DATA, db } = ctx;
    const idx = await json(join(DATA, "reference", "crate-index.json"), null);
    if (!idx) return send(req, res, 404, { error: "no crate index yet" });
    // per item: the meowdb id and when its price history was last read; every item is queued, stale ones first (lib/crate-queue.mjs)
    const mid = db.prepare("SELECT id, meowdb_id FROM items WHERE LOWER(name) = LOWER(?) AND meowdb_id IS NOT NULL LIMIT 1");
    const readAt = meowdbReadAt(db), pageOf = (row) => ({ url: "https://meowdb.com/msclassic/item-db/" + row.meowdb_id, readAt: readAt(row.id) });
    const scan = (c) => { const rows = [], missing = []; for (const it of c.items) { const row = mid.get(it.name) || mid.get(NAME_ALIAS[it.name]); if (row) rows.push(pageOf(row)); else missing.push(it.name); } return { ...byAge(rows), missing }; };
    // after the crates: the rest of the market (scrolls, stars, every kind of equip), so a long price history exists for more than fashion
    const q = (list) => list.map((w) => "'" + w + "'").join(",");
    const WEAPONS = ["Claw", "Dagger", "Bow", "Crossbow", "Polearm", "Spear", "Wand", "Staff", "One-Handed Sword", "One-Handed Axe", "One-Handed Blunt Weapon", "Two-Handed Sword", "Two-Handed Axe", "Two-Handed Blunt Weapon", "Knuckle", "Gun"];
    const ARMOUR = ["Hat", "Top", "Bottom", "Overall", "Shoes", "Gloves", "Cape", "Shield"];
    const GROUPS = [
      ["Market: scrolls", "(site_category = 'Scroll' OR site_sub IN ('Scroll','Return Scroll'))"],
      ["Market: throwing stars and ammo", "site_sub IN ('Throwing Star','Bullet','Arrow')"],
      ["Market: earrings and accessories", "site_sub IN (" + q(["Earring", "Accessory", "Pendant", "Face Accessory", "Eye Decoration", "Belt", "Medal", "Ring"]) + ")"],
      ["Market: weapons", "site_category = 'Equip' AND site_sub IN (" + q(WEAPONS) + ")"],
      ["Market: armour", "site_category = 'Equip' AND site_sub IN (" + q(ARMOUR) + ")"],
      ["Market: potions and use items", "site_category = 'Use' AND site_sub IN (" + q(["Potion", "Buff", "Food", "Stimulator", "Return Scroll", "Box"]) + ")"],
    ];
    const groupRows = GROUPS.map(([name, where]) => ({ name, rows: db.prepare("SELECT id, meowdb_id FROM items WHERE meowdb_id IS NOT NULL AND " + where).all() }));
    const gscan = (g) => ({ ...byAge(g.rows.map(pageOf)), missing: [] });
    const nC = idx.crates.length;
    const runs = [...idx.crates.map((c, i) => { const s = scan(c); return { i, crate: c.crate, start: c.start, period: c.period ?? null, items: c.items.length, done: s.done.length, todo: s.todo.length, missing: s.missing.length, complete: s.todo.length === 0 && s.missing.length === 0 }; }),
      ...groupRows.map((g, k) => { const s = gscan(g); return { i: nC + k, crate: g.name, start: null, period: null, items: g.rows.length, done: s.done.length, todo: s.todo.length, missing: 0, complete: s.todo.length === 0 }; })];
    const sp = new URL(req.url, "http://x").searchParams, iq = sp.get("i"), i = iq == null ? NaN : Number(iq);
    if (!Number.isInteger(i)) return send(req, res, 200, { crates: runs });
    const isGroup = i >= nC;
    const c = isGroup ? { crate: groupRows[i - nC]?.name, start: null } : idx.crates[i]; if (!c || !c.crate) return send(req, res, 404, { error: "no such crate" });
    const s2 = isGroup ? gscan(groupRows[i - nC]) : scan(c);
    return send(req, res, 200, { crate: c.crate, start: c.start, urls: [...s2.todo, ...s2.done], skipped: 0, missing: s2.missing });
  } })
  .add({ method: "GET", path: "/api/aliases", summary: "Known item spellings (?q=, at most 200) and the total.", handler: (req, res, c) => {
    const { send, db } = c;
    ensureAliases(db); const q = new URL(req.url, "http://x").searchParams.get("q"); return send(req, res, 200, { total: db.prepare("SELECT COUNT(*) AS n FROM item_aliases").get().n, rows: db.prepare("SELECT a.alias, a.source, i.name AS item FROM item_aliases a JOIN items i ON i.id = a.item_id WHERE ? IS NULL OR a.alias LIKE ? OR i.name LIKE ? ORDER BY i.name LIMIT 200").all(q || null, "%" + (q || "") + "%", "%" + (q || "") + "%") });
  } });
dataPostRoutes
  .add({ method: "POST", path: "/api/aliases/rebuild", summary: "Build the item spellings again.", limit: 1024, body: noBody, handler: (req, res, c) => c.send(req, res, 200, { ok: true, ...rebuildAliases(c.db) }) });

export async function routeData(req, res, p, { DATA, send: sendBase, readBody, db }) {
  // 200 answers of the static reference routes may be reused for 60 s (and shown stale for 5 min while revalidating); errors never
  const send = (rq, rs, status, body, type, pre) => {
    if (status === 200 && rq.method === "GET" && STATIC_GET.has(p)) rs.setHeader("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
    return sendBase(rq, rs, status, body, type, pre);
  };
  keepLegacyBody(req, p, readBody, MOVED);
  if (await dataRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataGetRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataPostRoutes.dispatch(req, res, p, { send, DATA, db }) || await liveRoutes.dispatch(req, res, p, { send, DATA, db })) return true;
  const live = await routeLive(req, res, p, { DATA, send, readBody });   // Maple Watch's live routes (maple-watch/routes-live.mjs)
  if (live !== null) return live;
  // The per-world list the meso.watch page loads (price, spread, trend, sold, asks, history per item), filed as declared fields.
  if (req.method === "POST" && p === "/api/mesowatch/list") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, fileMesoWatchList(db, b)); }
  if (req.method === "POST" && p === "/api/mesowatch/sold") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, { ok: true, ...fileMesoWatchSold(db, b.id, b.rows) }); }
  return null;
}

