// Hub routes for rules, alerts, data gaps and meowdb item cards.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { fileMesoWatchSold } from "./lib/ingest-mesowatch.mjs";
import { fileMesoWatchList } from "./lib/mesowatch-market.mjs";
import { itemByMeowdbId, fileApiAnswer } from "./lib/meowdb-market.mjs";
import { normalize as normalizeLayout, arrange as arrangeLayout } from "./formulas/vitals-layout.mjs";
import { readFile, writeFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { parseItemCard } from "./lib/item-card.mjs";
import { evaluateRules, dataGaps } from "./lib/rules.mjs";
import { readCatalog } from "./routes-catalog.mjs";
import { upsertItemStats } from "./lib/db.mjs";
import { skillBuild } from "./lib/skill-build.mjs";
import { canonicalKey, createLimiter } from "./formulas/key-send-policy.mjs";

async function json(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}
// latest buff alert for the overlay window (in memory: it only matters for the next few seconds)
let overlayAlert = null, overlayAlertSeq = 0;
// Maple Watch start key (in memory): which key is armed, and the latest press MWatch saw
let buffArm = { key: "", armed: false }, buffPress = { id: 0, at: 0 };
let buffState = { at: 0, seq: 0 }, buffCmd = { id: 0, cmd: "", i: null, at: 0 };
const safeSession = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
const safeFile = (s) => String(s || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 80);
const buffClients = new Set();
const keyLimiter = createLimiter({ perRuleMs: 1000, perMinute: 20 });
let keySendSeq = 0;
let lastSavedList = "";
let vitalsState = { at: 0, sharing: false, hp: null, mp: null, exp: null, stats: {} };
const stateOut = () => ({ ...buffState, age: buffState.at ? Date.now() - buffState.at : null, arm: buffArm, press: buffPress });
function broadcast(who, event, data) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of buffClients) if (c.who === who) { try { c.res.write(line); } catch { buffClients.delete(c); } }
}
async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(value, null, 1) + "\n", "utf8");
  await rename(file + ".tmp", file);
}

export async function loadScans(dataRoot) {
  const root = join(dataRoot, "cozy-markets", "items");
  const out = [];
  let ids = [];
  try { ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return out; }
  for (const id of ids) {
    const files = (await readdir(join(root, id))).filter((f) => f.endsWith(".json")).sort();
    if (!files.length) continue;
    out.push({ item_id: Number(id), record: JSON.parse(await readFile(join(root, id, files[files.length - 1]), "utf8")) });
  }
  return out;
}

async function loadCards(dataRoot) {
  const dir = join(dataRoot, "reference", "meowdb");
  const map = new Map();
  let files = [];
  try { files = await readdir(dir); } catch { return map; }
  for (const f of files.filter((x) => x.endsWith(".json"))) {
    const card = JSON.parse(await readFile(join(dir, f), "utf8"));
    if (card.item_id) map.set(Number(card.item_id), card);
  }
  return map;
}

// crate names that meowdb lists under another name
export const NAME_ALIAS = { "White Bandage": "White Bandage (Alt)" };

/** What a meowdb item card says about an item (category, type, level, class) fills what the hub has empty or marked "Other": the accurate place comes from meowdb. */
import { findItem, addAlias, ensureAliases, rebuildAliases } from "./lib/aliases.mjs";
import { releasedSkills } from "./lib/released.mjs";
import { ownIcons } from "./lib/own-icons.mjs";
import { memo as hubMemo } from "./lib/memo.mjs";
import { statSync, readdirSync } from "node:fs";
import { buffCatalog } from "./lib/buff-catalog.mjs";
export function applyCard(db, card) {
  const lvl = Number.isFinite(card.requirements?.level) ? card.requirements.level : null, job = card.requirements?.job ? String(card.requirements.job) : null;
  db.prepare(`UPDATE items SET
      site_category = CASE WHEN COALESCE(site_category, '') IN ('', 'Other') AND ? IS NOT NULL THEN ? ELSE site_category END,
      site_sub = CASE WHEN COALESCE(site_sub, '') IN ('', 'Other') AND ? IS NOT NULL THEN ? ELSE site_sub END,
      level = COALESCE(level, ?), job = COALESCE(job, ?), meowdb_id = COALESCE(meowdb_id, ?)
    WHERE meowdb_id = ? OR LOWER(name) = LOWER(?)`).run(card.category || null, card.category || null, card.subtype || null, card.subtype || null, lvl, job, card.item_id, card.item_id, card.name || "");
}

/** The list of saved reference pages: read once, rebuilt when a page folder changes (or after 5 min). */
export const referenceEntry = (DATA) => hubMemo.getAsync("reference", {
  ttl: 300000,
  version: () => { try { const base = join(DATA, "reference"); return readdirSync(base).map((site) => { try { return site + statSync(join(base, site, "pages")).mtimeMs; } catch { return site; } }).join("|"); } catch { return ""; } },
}, async () => {
  const out = [], base = join(DATA, "reference");
  for (const site of await readdir(base).catch(() => [])) for (const f of await readdir(join(base, site, "pages")).catch(() => [])) {
    if (!f.endsWith(".json")) continue;
    const j = JSON.parse(await readFile(join(base, site, "pages", f), "utf8"));
    out.push({ site, slug: f.replace(/[.]json$/, ""), url: j.url, title: j.title, captured_at: j.captured_at, headings: (j.headings || []).filter((h) => h.level <= 3).map((h) => h.text), chars: (j.text || "").length, sources: (j.sources || []).length });
  }
  return { pages: out };
});

/** Reference answers that only change when a capture or an extract is filed: the page keeps them a minute and may show an old copy while it checks. */
const STATIC_GET = new Set(["/api/buffs", "/api/buffs/catalog", "/api/crafting", "/api/npc-shops", "/api/looks-catalog", "/api/looks-available", "/api/skills", "/api/crate-index", "/api/reference"]);
const jsonObj = (key, msg) => (v) => (v && typeof v === "object" && !Array.isArray(v) && (key === "design" ? v.design && typeof v.design === "object" && !Array.isArray(v.design) : true) ? { ok: true, value: v } : { ok: false, error: msg });
const SKILL_LIMIT = 2 * 1024 * 1024;
/** Reference and design routes on the route table (size limit, body check and the generated API docs come with it). */
export const dataRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/rules", summary: "The saved alert rules.", handler: async (req, res, c) => c.send(req, res, 200, await json(join(c.DATA, "rules", "rules.json"), { rules: [] })) })
  .add({ method: "POST", path: "/api/rules", summary: "Save the alert rules: { rules: [...] }.", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.rules) ? { ok: true, value: v } : { ok: false, error: "expected { rules: [...] }" }), handler: async (req, res, c) => { const rules = /** @type {any} */ (c.body).rules; await writeJson(join(c.DATA, "rules", "rules.json"), { rules }); c.send(req, res, 200, { ok: true, count: rules.length }); } })
  .add({ method: "GET", path: "/api/skills", summary: "The full skill catalog of the Classic world (3rd and 4th job are parked until the game has them).", handler: async (req, res, c) => {
    const j = await json(join(c.DATA, "reference", "skills-catalog.json"), { updated_at: null, skills: [] });
    const skills = await releasedSkills(c.DATA, j.skills);
    c.send(req, res, 200, { ...j, count: skills.length, skills });
  } })
  .add({ method: "GET", path: "/api/buffs/catalog", summary: "Every timed buff (skill id, name, job, durations, picture) and the frame and shade pictures Maple Watch and MWatch recognise from.", handler: async (req, res, c) => c.send(req, res, 200, await buffCatalog(c.DATA)) })
  .add({ method: "GET", path: "/api/skill-build", summary: "One character's skills: ?job= and ?level= give the job line, SP per job, max levels and buff lengths.", handler: async (req, res, c) => { const q = new URL(req.url, "http://x").searchParams; c.send(req, res, 200, await skillBuild(c.DATA, { job: q.get("job"), level: q.get("level") })); } })
  .add({ method: "GET", path: "/api/overlay", summary: "The saved overlay design.", handler: async (req, res, c) => c.send(req, res, 200, await json(join(c.DATA, "overlay.json"), { design: null })) })
  .add({ method: "POST", path: "/api/overlay", summary: "Save the overlay design: { design: {...} }; MWatch uses it at once.", limit: 256 * 1024, body: jsonObj("design", "design (an object) required"), handler: async (req, res, c) => {
    await writeFile(join(c.DATA, "overlay.json"), JSON.stringify({ updated_at: new Date().toISOString(), design: /** @type {any} */ (c.body).design }, null, 1));
    broadcast("app", "design", /** @type {any} */ (c.body).design);
    c.send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", path: "/api/skills", summary: "File the skill catalog from meowdb: { skills: [...] } (up to 2000).", limit: SKILL_LIMIT, body: (/** @type {any} */ v) => (v && Array.isArray(v.skills) && v.skills.length ? { ok: true, value: v } : { ok: false, error: "skills (a list) required" }), handler: async (req, res, c) => {
    const body = /** @type {any} */ (c.body);
    const skills = body.skills.slice(0, 2000).map((x) => ({ name: String(x.name || "").slice(0, 80), job: String(x.job || "").slice(0, 40), rank: String(x.rank || "").slice(0, 20), max_level: Number(x.max_level) || null, cooldown: x.cooldown ? String(x.cooldown).slice(0, 40) : null, duration: x.duration ? String(x.duration).slice(0, 60) : null, description: String(x.description || "").slice(0, 600), prerequisite: x.prerequisite ? String(x.prerequisite).slice(0, 200) : null, icon_url: x.icon_url ? String(x.icon_url).slice(0, 300) : null, source_url: x.source_url ? String(x.source_url).slice(0, 200) : null, source: "meowdb.com" }));
    const out = { updated_at: new Date().toISOString(), source: "https://meowdb.com/msclassic/skills", count: skills.length, skills };
    await mkdir(join(c.DATA, "reference"), { recursive: true });
    await writeFile(join(c.DATA, "reference", "skills-catalog.json"), JSON.stringify(out, null, 1));
    c.send(req, res, 200, { ok: true, count: skills.length });
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataGetRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/overlay/alert", summary: "Read /api/overlay/alert", handler: async (req, res, c) => {
    const { send } = c;
      return send(req, res, 200, overlayAlert ?? { id: 0, text: "", at: 0 });
  } })
  .add({ method: "GET", path: "/api/data-gaps", summary: "Read /api/data-gaps", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const scans = await loadScans(DATA);
      const cat = await readCatalog(DATA);
      const cards = await loadCards(DATA);
      return send(req, res, 200, { gaps: dataGaps(cat.items, scans, cards), cards: cards.size });
  } })
  .add({ method: "GET", path: "/api/reference", summary: "Reference pages saved from other sites (formulas, classes, guides): the readable text of each page, its headings, and its scripts and styles.", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const e = await referenceEntry(DATA);
      return send(req, res, 200, e.text, JSON_TYPE, e.pre);
  } })
  .add({ method: "GET", path: "/api/crates", summary: "Buffs (potions, food, blessings): effect, duration, which buffs share a slot (cannot be used together), where to buy and who drops it, with inactive entries kept (areas or sources that do not exist in", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const j = await json(join(DATA, "reference", "crates.json"), null);
      return send(req, res, j ? 200 : 404, j || { error: "no cash shop sales yet: open the nexon.com/maplestory news pages with the extension" });
  } })
  .add({ method: "GET", path: "/api/crafting/ingredients", summary: "Read /api/crafting/ingredients", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const j = await json(join(DATA, "reference", "crafting.json"), null);
      if (!j) return send(req, res, 404, { error: "no crafting data yet" });
      const names = [...new Set(j.recipes.flatMap((r) => r.ingredients.map((i) => i.name)))];
      const rows = names.map((n) => { const it = db.prepare("SELECT id, usual FROM items WHERE LOWER(name) = LOWER(?) ORDER BY (usual IS NOT NULL) DESC LIMIT 1").get(n); return { name: n, id: it?.id ?? null, usual: it?.usual ?? null }; });
      return send(req, res, 200, { ingredients: rows, priced: rows.filter((x) => x.usual != null).length, total: rows.length });
  } })
  .add({ method: "GET", path: "/api/coverage-of", summary: "What the hub holds, per kind of item and per source: icons, names, current prices (cozy.markets, meso.watch), listings, sales, long history (meowdb), and when each was last seen.", handler: async (req, res, c) => {
    const { send, db } = c;
      const sp = new URL(req.url, "http://x").searchParams, grp = sp.get("grp") || "", byTop = sp.get("by") === "top";
      const where = byTop ? "COALESCE(NULLIF(i.site_category, ''), 'Other') = ?" : "COALESCE(NULLIF(i.site_sub, ''), NULLIF(i.site_category, ''), 'Other') = ?";
      const r = db.prepare(`SELECT COUNT(*) AS items,
          SUM(CASE WHEN i.icon_url IS NOT NULL AND i.icon_url <> '' THEN 1 ELSE 0 END) AS icons,
          SUM(CASE WHEN COALESCE(i.site_sub,'') NOT IN ('','Other') THEN 1 ELSE 0 END) AS has_type,
          SUM(CASE WHEN i.level IS NOT NULL THEN 1 ELSE 0 END) AS has_level,
          SUM(CASE WHEN i.job IS NOT NULL AND i.job <> '' THEN 1 ELSE 0 END) AS has_job,
          SUM(CASE WHEN i.game_id IS NOT NULL THEN 1 ELSE 0 END) AS has_game_id,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id) THEN 1 ELSE 0 END) AS has_card,
          SUM(CASE WHEN i.meowdb_id IS NOT NULL AND (NOT EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id) OR i.icon_url IS NULL OR i.level IS NULL OR i.job IS NULL OR COALESCE(i.site_sub,'') IN ('','Other')) THEN 1 ELSE 0 END) AS fillable
        FROM items i WHERE ${where}`).get(grp);
      const fields = ["icons", "has_type", "has_level", "has_job", "has_game_id", "has_card"];
      const pct = r.items ? Math.round((fields.reduce((t, k) => t + (r[k] || 0), 0) / (fields.length * r.items)) * 100) : 0;
      return send(req, res, 200, { grp, ...r, pct });
  } })
  .add({ method: "GET", path: "/api/coverage", summary: "Read /api/coverage", handler: async (req, res, c) => {
    const { send, db } = c;
      const ce = hubMemo.get("coverage", { ttl: 30000, volatile: ["updated"] }, () => {
      const rows = db.prepare(`SELECT COALESCE(NULLIF(i.site_sub, ''), NULLIF(i.site_category, ''), 'Other') AS grp, i.site_category AS cat,
          COUNT(*) AS items,
          SUM(CASE WHEN i.icon_url IS NOT NULL AND i.icon_url <> '' THEN 1 ELSE 0 END) AS icons,
          SUM(CASE WHEN i.meowdb_id IS NOT NULL THEN 1 ELSE 0 END) AS meowdb_page,
          SUM(CASE WHEN i.level IS NOT NULL THEN 1 ELSE 0 END) AS has_level,
          SUM(CASE WHEN i.job IS NOT NULL AND i.job <> '' THEN 1 ELSE 0 END) AS has_job,
          SUM(CASE WHEN i.game_id IS NOT NULL THEN 1 ELSE 0 END) AS has_game_id,
          SUM(CASE WHEN COALESCE(i.site_sub,'') NOT IN ('','Other') THEN 1 ELSE 0 END) AS has_type,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id) THEN 1 ELSE 0 END) AS has_card,
          SUM(CASE WHEN i.usual IS NOT NULL THEN 1 ELSE 0 END) AS has_price,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM daily_prices d WHERE d.item_id = i.id AND d.source = 'meowdb') THEN 1 ELSE 0 END) AS history,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM price_points x WHERE x.item_id = i.id AND x.source = 'cozy.markets') THEN 1 ELSE 0 END) AS cozy_price,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM price_points x WHERE x.item_id = i.id AND x.source = 'meso.watch') THEN 1 ELSE 0 END) AS meso_price,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM scans s WHERE s.item_id = i.id) THEN 1 ELSE 0 END) AS listings,
          SUM(CASE WHEN EXISTS (SELECT 1 FROM sales y WHERE y.item_id = i.id) THEN 1 ELSE 0 END) AS sales,
          MAX((SELECT MAX(captured_at) FROM scans s WHERE s.item_id = i.id)) AS last_listings,
          MAX((SELECT MAX(captured_at) FROM price_points x WHERE x.item_id = i.id AND x.source = 'cozy.markets')) AS last_cozy,
          MAX((SELECT MAX(captured_at) FROM price_points x WHERE x.item_id = i.id AND x.source = 'meso.watch')) AS last_meso,
          MAX((SELECT MAX(day) FROM daily_prices d WHERE d.item_id = i.id AND d.source = 'meowdb')) AS last_history
        FROM items i GROUP BY grp ORDER BY items DESC`).all();
      const one = (q) => db.prepare(q).get();
      const sources = [
        { source: "cozy.markets", what: "current prices, listings, sales", last: one("SELECT MAX(captured_at) AS t FROM price_points WHERE source = 'cozy.markets'")?.t, rows: one("SELECT COUNT(*) AS n FROM price_points WHERE source = 'cozy.markets'")?.n },
        { source: "meso.watch", what: "current prices (table you open)", last: one("SELECT MAX(captured_at) AS t FROM price_points WHERE source = 'meso.watch'")?.t, rows: one("SELECT COUNT(*) AS n FROM price_points WHERE source = 'meso.watch'")?.n },
        { source: "meowdb.com", what: "long price history, item cards", last: one("SELECT MAX(captured_at) AS t FROM daily_prices WHERE source = 'meowdb'")?.t, rows: one("SELECT COUNT(*) AS n FROM daily_prices WHERE source = 'meowdb'")?.n },
        { source: "sales", what: "individual sales (cozy.markets)", last: one("SELECT MAX(captured_at) AS t FROM sales")?.t, rows: one("SELECT COUNT(*) AS n FROM sales")?.n },
        { source: "listings", what: "shop listings per scan", last: one("SELECT MAX(captured_at) AS t FROM scans")?.t, rows: one("SELECT COUNT(*) AS n FROM listings")?.n },
      ];
      return { updated: new Date().toISOString(), groups: rows, sources, totals: one("SELECT COUNT(*) AS items FROM items") };
      });
      return send(req, res, 200, ce.text, JSON_TYPE, ce.pre);
  } })
  .add({ method: "GET", path: "/api/gap-ids", summary: "One cell of the coverage table: the items of one kind that miss one field, with the ids each source needs.   /api/gap-ids?grp=Gloves&field=icons   (grp 'All items' = every kind)", handler: async (req, res, c) => {
    const { send, db } = c;
      const sp = new URL(req.url, "http://x").searchParams, grp = sp.get("grp") || "", field = sp.get("field") || "";
      const MISSING = {
        icons: "i.icon_url IS NULL OR i.icon_url = ''", meowdb_page: "i.meowdb_id IS NULL", has_level: "i.level IS NULL", has_job: "i.job IS NULL OR i.job = ''", has_game_id: "i.game_id IS NULL",
        has_type: "COALESCE(i.site_sub,'') IN ('','Other')", has_card: "NOT EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id)",
        history: "NOT EXISTS (SELECT 1 FROM daily_prices d WHERE d.item_id = i.id AND d.source = 'meowdb')",
        cozy_price: "NOT EXISTS (SELECT 1 FROM price_points x WHERE x.item_id = i.id AND x.source = 'cozy.markets')",
        meso_price: "NOT EXISTS (SELECT 1 FROM price_points x WHERE x.item_id = i.id AND x.source = 'meso.watch')",
        listings: "NOT EXISTS (SELECT 1 FROM scans s WHERE s.item_id = i.id)", sales: "NOT EXISTS (SELECT 1 FROM sales y WHERE y.item_id = i.id)",
      };
      if (!MISSING[field]) return send(req, res, 400, { error: "unknown field" });
      const all = !grp || grp === "All items";
      const rows = db.prepare(`SELECT i.id, i.meowdb_id, i.game_id FROM items i WHERE (${MISSING[field]}) ${all ? "" : "AND COALESCE(NULLIF(i.site_sub, ''), NULLIF(i.site_category, ''), 'Other') = ?"}`).all(...(all ? [] : [grp]));
      return send(req, res, 200, { grp, field, total: rows.length, ids: rows.map((r) => r.id), meowdb_ids: rows.map((r) => r.meowdb_id).filter((x) => x != null), game_ids: rows.map((r) => r.game_id).filter((x) => x != null) });
  } })
  .add({ method: "GET", path: "/api/scan-plan", summary: "What to scan: scrolls or equipment picked by category, class, level, stat and scroll tier, with what the hub already holds for each item.   /api/scan-plan?scope=scrolls|equips&subs=Claw,Gloves&stats=c", handler: async (req, res, c) => {
    const { send, db } = c;
      const sp = new URL(req.url, "http://x").searchParams, list = (k) => String(sp.get(k) || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (sp.get("grp")) {   // the items of one kind (a row of the coverage table) that miss a card, icon, level, class or type
        const grp = sp.get("grp"), byTop = sp.get("by") === "top", rows = db.prepare(`SELECT i.id, i.name, i.meowdb_id FROM items i WHERE ${byTop ? "COALESCE(NULLIF(i.site_category, ''), 'Other')" : "COALESCE(NULLIF(i.site_sub, ''), NULLIF(i.site_category, ''), 'Other')"} = ? AND i.meowdb_id IS NOT NULL
            AND (NOT EXISTS (SELECT 1 FROM cards c WHERE c.item_id = i.meowdb_id) OR i.icon_url IS NULL OR i.level IS NULL OR i.job IS NULL OR COALESCE(i.site_sub,'') IN ('','Other'))`).all(grp);
        return send(req, res, 200, { grp, total: rows.length, meowdb_ids: rows.map((r) => r.meowdb_id) });
      }
      if (sp.get("gap") === "listings") {   // the last scan saved no listings while the market page counted 3+ listed: scan again
        const rows = db.prepare(`WITH ls AS (SELECT item_id, MAX(captured_at) at FROM scans GROUP BY item_id),
          sn AS (SELECT item_id, listed, captured_at FROM market_snapshots m WHERE captured_at = (SELECT MAX(captured_at) FROM market_snapshots WHERE item_id = m.item_id))
          SELECT i.id, i.name, i.game_id, sn.listed, sn.captured_at AS snapshot_at, ls.at AS last_scan FROM ls JOIN scans s ON s.item_id = ls.item_id AND s.captured_at = ls.at
          JOIN sn ON sn.item_id = ls.item_id JOIN items i ON i.id = ls.item_id
          WHERE sn.listed >= 3 AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.scan_id = s.id) ORDER BY sn.listed DESC`).all();
        return send(req, res, 200, { gap: "listings", total: rows.length, items: rows });
      }
      const scope = sp.get("scope") === "equips" ? "equips" : "scrolls";
      const STAT_NAME = { watk: ["Attack Scroll"], matk: ["Magic Attack"], critRate: ["Crit. Rate"], critDmg: ["Crit. Damage"], luk: [" LUK"], dex: [" DEX"], str: [" STR"], int: [" INT"], acc: ["Accuracy"], avoid: ["Evasion"], speed: [" Speed"], jump: [" Jump"], hp: [" HP"], mp: [" MP"], wdef: [" DEF", "Def."] };
      const where = [], args = [];
      if (scope === "scrolls") {
        where.push("(i.site_category = 'Scroll' OR i.site_sub IN ('Scroll'))");
        const subs = list("subs");   // slot words: Claw, Gloves, Cape, Earring, Hat, Shoes, Bow, ... matched against the scroll name
        if (subs.length) { where.push("(" + subs.map(() => "LOWER(i.name) LIKE ?").join(" OR ") + ")"); for (const x of subs) args.push(x.toLowerCase() + " %"); }
        const stats = list("stats").flatMap((k) => STAT_NAME[k] || []);
        if (stats.length) { where.push("(" + stats.map(() => "i.name LIKE ?").join(" OR ") + ")"); for (const x of stats) args.push("%" + x + "%"); }
        const tiers = list("tiers"); if (tiers.length) { where.push("(" + tiers.map(() => "i.name LIKE ?").join(" OR ") + ")"); for (const t of tiers) args.push("%: " + t + "%"); }
      } else {
        where.push("i.site_category = 'Equip'");
        // cash equips (meowdb: "Cash Equip / …") have no upgrade slots: never scanned for scrolling
        where.push("NOT EXISTS (SELECT 1 FROM item_stats cs WHERE cs.name_key = LOWER(i.name) AND cs.stat = 'category_meowdb' AND cs.raw LIKE 'Cash%')");
        const subs = list("subs"); if (subs.length) { where.push("i.site_sub IN (" + subs.map(() => "?").join(",") + ")"); args.push(...subs); }
        const job = sp.get("job"); if (job && job !== "all") { where.push("(i.job = ? OR i.job = 'Any' OR i.job IS NULL)"); args.push(job); }
        if (Number(sp.get("lvMin")) > 0) { where.push("i.level >= ?"); args.push(Number(sp.get("lvMin"))); }
        if (Number(sp.get("lvMax")) > 0) { where.push("i.level <= ?"); args.push(Number(sp.get("lvMax"))); }
      }
      const rows = db.prepare(`SELECT i.id, i.name, i.site_sub AS sub, i.level, i.job, i.meowdb_id, i.game_id,
          (SELECT COUNT(*) FROM daily_prices d WHERE d.item_id = i.id AND d.source = 'meowdb') AS history_days,
          (SELECT MAX(captured_at) FROM scans s WHERE s.item_id = i.id) AS last_scan,
          (SELECT COUNT(*) FROM sales x WHERE x.item_id = i.id) AS sales
        FROM items i WHERE ${where.join(" AND ")} ORDER BY i.site_sub, i.level, i.name LIMIT 3000`).all(...args);
      const day = Date.now() - 24 * 3600e3;
      return send(req, res, 200, { scope, total: rows.length, no_history: rows.filter((r) => !r.history_days).length, no_meowdb_page: rows.filter((r) => !r.meowdb_id).length, never_scanned: rows.filter((r) => !r.last_scan).length, no_game_id: rows.filter((r) => !r.game_id).length, scan_stale: rows.filter((r) => !r.last_scan || Date.parse(r.last_scan) < day).length, items: rows });
  } })
  .add({ method: "GET", path: "/api/looks-catalog", summary: "Read /api/looks-catalog", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const j = await json(join(DATA, "reference", "looks-catalog.json"), null);
      return send(req, res, j ? 200 : 404, j || { error: "no appearance catalogue yet: open msclassicfashion.com/en/discoveries with the extension" });
  } })
  .add({ method: "GET", path: "/api/looks-available", summary: "Read /api/looks-available", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const j = await json(join(DATA, "reference", "looks-available.json"), null);
      return send(req, res, j ? 200 : 404, j || { error: "no hair and face lists yet: open msclassicfashion.com/en/beauty with the extension" });
  } })
  .add({ method: "GET", path: "/api/crate-index", summary: "Read /api/crate-index", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const j = await json(join(DATA, "reference", "crate-index.json"), null);
      return send(req, res, j ? 200 : 404, j || { error: "no crate index yet" });
  } })
  .add({ method: "GET", path: "/api/crafting", summary: "Read /api/crafting", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const j = await json(join(DATA, "reference", "crafting.json"), null);
      if (j) { const { cleanRecipe } = await import("./lib/crafting.mjs"); j.recipes = (j.recipes || []).map(cleanRecipe); }
      if (j && db) {
        const memo = new Map(), look = (n) => { if (memo.has(n)) return memo.get(n); const f = findItem(db, n); const r = f ? db.prepare("SELECT id, icon_url, usual FROM items WHERE id = ?").get(f.id) : null; const v = r ? { id: r.id, icon_url: r.icon_url, usual: r.usual } : null; memo.set(n, v); return v; };
        for (const r of j.recipes || []) { const o = look(r.name); if (o) { r.item_id = o.id; r.icon_url = o.icon_url; r.usual = o.usual; } for (const g of r.ingredients || []) { const i = look(g.name); if (i) { g.item_id = i.id; g.icon_url = i.icon_url; g.usual = i.usual; } } }
        // Names with no items row or no icon: use the name cache, and fill it in the background for next time.
        const { iconByName, resolveNames } = await import("./lib/icons.mjs");
        const missing = [];
        for (const r of j.recipes || []) for (const x of [r, ...(r.ingredients || [])]) { if (x.icon_url) continue; const u = iconByName(DATA, x.name); if (u) x.icon_url = u; else if (u === undefined) missing.push(x.name); }
        if (missing.length) resolveNames(DATA, missing).catch(() => {});
      }
      return send(req, res, j ? 200 : 404, j || { error: "no crafting data yet: capture meowdb.com/msclassic/crafting with every discipline expanded" });
  } })
  .add({ method: "GET", path: "/api/npc-shops", summary: "Read /api/npc-shops", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const j = await json(join(DATA, "reference", "npc-shops.json"), null);
      return send(req, res, j ? 200 : 404, j || { error: "no NPC shop data yet: capture meowdb.com/msclassic/npc-shops and run scripts/build-npc-shops.mjs" });
  } })
  .add({ method: "GET", path: "/api/buffs", summary: "Read /api/buffs", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const EFFECT = { attack_power: { stat: "ap", label: "Attack power" }, m_atk: { stat: "matk", label: "Magic attack" }, acc: { stat: "acc", label: "Accuracy" }, avoid: { stat: "avoid", label: "Avoidability" }, speed: { stat: "speed", label: "Speed" }, jump: { stat: "jump", label: "Jump" }, crit: { stat: "critRate", label: "Critical rate", pct: true }, cdmg: { stat: "critDmg", label: "Critical damage", pct: true }, w_atk: { stat: "watk", label: "Weapon attack" }, w_def: { stat: "wdef", label: "Weapon defense" }, m_def: { stat: "mdef", label: "Magic defense" } };
      const be = await hubMemo.getAsync("buffs", { ttl: 60000 }, async () => {
      const out = [];
      // old captures kept the page's escapes (Drake&#x27;s Meat): decoded here, so the same item from the game files is not listed a second time
      const unesc = (s) => (typeof s === "string" ? s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : s);
      for (const r of db.prepare("SELECT item_id, json FROM cards").all()) {
        const c = JSON.parse(r.json); c.name = unesc(c.name); c.description = unesc(c.description);
        if (!c.stats?.duration) continue;
        const item = db.prepare("SELECT id, name, usual, icon_url, game_id FROM items WHERE LOWER(name) = LOWER(?) OR id = ? ORDER BY (LOWER(name) = LOWER(?)) DESC LIMIT 1").get(c.name, c.item_id, c.name) || {};
        const effects = Object.entries(c.stats).filter(([k]) => EFFECT[k]).map(([k, v]) => ({ key: k, ...EFFECT[k], value: v.value }));
        out.push({ id: item.id ?? c.item_id, meowdb_id: c.item_id, name: c.name, category: c.category, subtype: c.subtype, description: c.description ?? null, effects, duration_min: c.stats.duration.value, npc_sell_back: c.stats.npc_sell_back_per_unit?.value ?? null, max_per_stack: c.stats.max_per_stack?.value ?? null, tradeable: (c.tags || []).some((t) => /tradeable/i.test(t)),
          slot: c.stacking?.slot ?? null, conflicts_with: c.stacking?.same_slot ?? [], stacking_rule: c.stacking?.rule ?? null, buy: c.buy || [], drops: c.drops || [], price: item.usual ?? null, icon_url: item.icon_url ?? c.icon_url ?? null,
          links: { cozy: `https://cozy.markets/items/${item.id ?? c.item_id}`, meowdb: `https://meowdb.com/msclassic/item-db/${c.item_id}` }, source: "meowdb.com + cozy.markets" });
      }
      // every buff item the game files have a length for (Maplemas Ham, the roasted foods ...) that meowdb has no card for
      const seen = new Set(out.map((x) => x.name.toLowerCase()));
      for (const e of (await buffCatalog(DATA)).items) {
        if (seen.has(e.name.toLowerCase())) continue;
        out.push({ id: e.id, meowdb_id: null, game_id: e.id, name: e.name, category: "Use", subtype: "Buff", description: e.description || null, effects: e.effects, duration_min: Math.round((e.timeSec / 60) * 100) / 100, npc_sell_back: null, max_per_stack: null,
          tradeable: null, slot: null, conflicts_with: [], stacking_rule: null, buy: [], drops: [], price: null, icon_url: `/data/icons/game/${e.id}.png`, links: {}, source: "game files" });
      }
      return ownIcons({ buffs: out.sort((a, b) => a.name.localeCompare(b.name)) });
      });
      return send(req, res, 200, be.text, JSON_TYPE, be.pre);
  } });
/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataPostRoutes = createRouteTable()
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/overlay/live", summary: "live preview while designing: MWatch draws the design over the game until 'on' is false", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const icon = String(body?.icon ?? "");
      broadcast("app", "live", { on: !!body?.on, design: body?.design ?? null, buff: String(body?.buff ?? "").slice(0, 60), key: String(body?.key ?? "").slice(0, 20), icon: icon.length < 200000 ? icon : "" });
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/overlay/alert", summary: "Buff alerts: the Maple Watch page posts one when a buff is gone; the overlay window polls the latest one.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const text = String(body?.text ?? "").slice(0, 120), clear = !!body?.clear;
      if (!text && !clear) return send(req, res, 400, { error: "text required" });
      const icon = String(body?.icon ?? "");
      // hold: stays on the game until a clear for the same buff comes
      overlayAlert = { id: ++overlayAlertSeq, text, buff: String(body?.buff ?? "").slice(0, 60), key: String(body?.key ?? "").slice(0, 20), icon: icon.length < 200000 ? icon : "", hold: !!body?.hold, clear, at: Date.now() };
      broadcast("app", "alert", overlayAlert);
      return send(req, res, 200, { ok: true, id: overlayAlert.id });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/nx-teach", summary: "a recording's own notes (the map-change recorder: brightness and match scores per look) next to its pictures NX reader: an icon you named after it was not recognised (its picture and how the matching ", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const body = c.body; if (!body?.name) return send(req, res, 400, { error: "name required" });
      const dir = join(DATA, "nx-teach"); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${Date.now()}-${String(body.name).replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}.json`), JSON.stringify(body));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/sendkey", summary: "Key send request (W3): the page asks, MWatch decides. Off by default in MWatch; this route only checks the key name and the rate.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const key = canonicalKey(body?.key), rule = String(body?.rule ?? "").slice(0, 40);
      if (!key) return send(req, res, 400, { error: "key not allowed" });
      const ok = keyLimiter.allow(rule, Date.now());
      if (!ok.ok) return send(req, res, 429, { error: ok.reason });
      const apps = [...buffClients].filter((c) => c.who === "app").length;
      if (!apps) return send(req, res, 503, { error: "MWatch is not running" });
      broadcast("app", "sendkey", { id: ++keySendSeq, key, rule, at: Date.now() });
      return send(req, res, 200, { ok: true, id: keySendSeq, key });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/meowdb/api-capture", summary: "The JSON behind meowdb's price charts: the daily history (asking prices as 'meowdb', sold prices as 'meowdb-sold') and the market summary are filed straight into the database (daily_prices, meowdb_mar", handler: async (req, res, c) => {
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
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/mesowatch/item", summary: "The write routes for crafting, NPC shops, looks, the item index and fashion were removed: nothing posted to them (lib/direct-ingest.mjs files them from the direct readers). One item from meso.watch, r", handler: async (req, res, c) => {
    const { send, db } = c;
      const b = c.body;
      const gid = Number(String(b.id || "").split(":").pop()); const item = gid ? db.prepare("SELECT id FROM items WHERE game_id = ? LIMIT 1").get(gid) : null;
      if (!item) return send(req, res, 200, { ok: true, matched: false });
      const at = new Date().toISOString(); let days = 0, listings = 0;
      if (Array.isArray(b.history)) { const put = db.prepare("INSERT OR REPLACE INTO daily_prices (item_id, day, source, median, low, high, n, captured_at) VALUES (?, ?, 'meso.watch', ?, ?, ?, ?, ?)"); for (const h of b.history) { if (h.date && h.median > 0) { put.run(item.id, String(h.date).slice(0, 10), h.median, h.low ?? null, h.high ?? null, h.sold ?? null, at); days++; } } }
      if (Array.isArray(b.rows) && b.rows.length) {
        const scan = db.prepare("INSERT INTO scans (item_id, window_label, window_seconds, captured_at, source, listing_count) VALUES (?, ?, ?, ?, ?, ?)").run(item.id, "meso.watch live", 86400, at, "meso.watch", b.rows.length);
        const ins = db.prepare("INSERT INTO listings (scan_id, item_id, price, qty, channel, room, shop, map_name, listed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        for (const r of b.rows) { if (r.price > 0) { ins.run(scan.lastInsertRowid, item.id, r.price, r.qty ?? 1, r.channel ?? null, r.room ?? null, r.seller ?? null, r.map ?? null, r.seen ?? null); listings++; } }
      }
      return send(req, res, 200, { ok: true, matched: true, item_id: item.id, days, listings });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/fix-categories", summary: "Read /api/fix-categories", handler: async (req, res, c) => {
    const { send, db } = c;
      let n = 0; for (const r of db.prepare("SELECT json FROM cards").all()) { try { applyCard(db, JSON.parse(r.json)); n++; } catch { /* skip */ } }
      const { sortUnsorted } = await import("./lib/sort-other.mjs"); const sorted = sortUnsorted(db);
      return send(req, res, 200, { ok: true, cards: n, sorted, uncategorised: db.prepare("SELECT COUNT(*) AS n FROM items WHERE COALESCE(site_sub,'') IN ('','Other')").get().n });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/meowdb/card", summary: "Read /api/meowdb/card", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const body = c.body;
      /** @type {any} */
      const card = parseItemCard(body.html, { url: body.url || null, capturedAt: new Date().toISOString() });
      if (!card.item_id) return send(req, res, 400, { error: "could not find the item number on the card" });
      // meowdb asks for permission and credit before its data is used. Stored with that status until you confirm.
      card.permission_status = "unconfirmed: email meowdb.com before use, and credit meowdb";
      await writeJson(join(DATA, "reference", "meowdb", `item-${card.item_id}.json`), card);
      if (db) {
        db.prepare("INSERT OR REPLACE INTO cards (item_id, name, json, source_url, captured_at, permission_status) VALUES (?, ?, ?, ?, ?, ?)")
          .run(card.item_id, card.name, JSON.stringify(card), card.source_url, card.captured_at, card.permission_status);
        // Requirements and stats by name: the same item has a different id on every site.
        const stats = {};
        for (const [k, v] of Object.entries(card.requirements || {})) if (v !== null && v !== undefined) stats[`req_${k}`] = typeof v === "number" ? v : { value: null, raw: String(v) };
        for (const [k, v] of Object.entries(card.stats || {})) stats[k] = { value: v.value, raw: v.raw };
        if (card.category) stats.category_meowdb = { value: null, raw: [card.category, card.subtype].filter(Boolean).join(" / ") };
        { const own = db.prepare("SELECT id FROM items WHERE meowdb_id = ? AND LOWER(name) = LOWER(?)").all(card.item_id, card.name || ""); const pick = own.length === 1 ? own[0].id : (db.prepare("SELECT id FROM items WHERE meowdb_id = ? AND LOWER(name) = LOWER(?) AND LOWER(COALESCE(site_sub, '')) = LOWER(?)").get(card.item_id, card.name || "", card.subtype || "")?.id ?? null); if (card.name) upsertItemStats(db, { name: card.name, source: "meowdb.com", status: card.permission_status, capturedAt: card.captured_at, stats, itemId: pick }); }
        if (card.name) db.prepare("UPDATE items SET meowdb_id = ?, icon_source = COALESCE(icon_source, ?) WHERE LOWER(name) = LOWER(?)").run(card.item_id, card.icon_url, card.name);
        applyCard(db, card);
      }
      return send(req, res, 200, { ok: true, item_id: card.item_id, name: card.name, missing: card.missing });
  } });
/** Routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataMoreRoutes = createRouteTable()
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/note", summary: "Write /api/buffwatch/note", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      const body = c.body; const session = safeSession(body.session);
      if (!session || !body.data) return send(req, res, 400, { error: "session and data required" });
      await mkdir(join(recRoot, session), { recursive: true });
      await writeFile(join(recRoot, session, "log.json"), JSON.stringify(body.data, null, 1));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/frame", summary: "Write /api/buffwatch/frame", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      const body = c.body;
      const session = safeSession(body.session), file = safeFile(body.file);
      const png = String(body.png || "").replace(/^data:image\/png;base64,/, "");
      if (!session || !file.endsWith(".png") || !png) return send(req, res, 400, { error: "session, file (.png) and png required" });
      await mkdir(join(recRoot, session), { recursive: true });
      await writeFile(join(recRoot, session, file), Buffer.from(png, "base64"));
      return send(req, res, 200, { ok: true });
  } })
  .add({ method: "GET", path: "/api/buffwatch/sessions", summary: "Read /api/buffwatch/sessions", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      let dirs = []; try { dirs = (await readdir(recRoot, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch {}
      return send(req, res, 200, { sessions: dirs });
  } })
  .add({ method: "GET", path: "/api/buffwatch/file", summary: "Read /api/buffwatch/file", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      const q = new URL(req.url, "http://x").searchParams, session = safeSession(q.get("session")), file = safeFile(q.get("file"));
      if (!session || !file.endsWith(".png")) return send(req, res, 400, { error: "session and file required" });
      try { const buf = await readFile(join(recRoot, session, file)); res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "max-age=86400" }); return res.end(buf); } catch { return send(req, res, 404, { error: "not found" }); }
  } })
  .add({ method: "GET", path: "/api/buffwatch/frames", summary: "Read /api/buffwatch/frames", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      const session = safeSession(new URL(req.url, "http://x").searchParams.get("session"));
      if (!session) return send(req, res, 400, { error: "session required" });
      let files = []; try { files = (await readdir(join(recRoot, session))).filter((f) => f.endsWith(".png")).sort(); } catch {}
      return send(req, res, 200, { session, files });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/open", summary: "Write /api/buffwatch/open", handler: async (req, res, c) => {
    const { send, DATA } = c;
    const recRoot = join(DATA, "buffwatch", "recordings");
      const body = c.body;
      const session = safeSession(body.session), dir = session ? join(recRoot, session) : recRoot;
      await mkdir(dir, { recursive: true });
      const { spawn } = await import("node:child_process");
      spawn("explorer.exe", [dir], { detached: true, stdio: "ignore" }).unref();
      return send(req, res, 200, { ok: true, dir });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/arm", summary: "Start key: the page arms a key; MWatch (which only reads whether that key is down) reports a press; the page picks it up.", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      buffArm = { key: String(body.key || "").slice(0, 20), armed: !!body.armed };
      broadcast("app", "arm", buffArm);
      return send(req, res, 200, { ok: true, ...buffArm });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/press", summary: "Write /api/buffwatch/press", handler: async (req, res, c) => {
    const { send } = c;
      if (buffArm.armed) { buffPress = { id: buffPress.id + 1, at: Date.now() }; broadcast("page", "press", buffPress); }
      return send(req, res, 200, { ok: true, press: buffPress });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/state", summary: "Write /api/buffwatch/state", handler: async (req, res, c) => {
    const { send, DATA } = c;
      const body = c.body;
      // two Maple Watch tabs open: the one sharing the game wins; a second tab that is not sharing must not make MWatch flip
      // between "Watching" and "Get started" every second
      if (!body.sharing && buffState.sharing && body.tab && buffState.tab && body.tab !== buffState.tab && Date.now() - buffState.at < 5000) return send(req, res, 200, { ok: true, ignored: true });
      buffState = { ...body, at: Date.now(), seq: buffState.seq + 1 };
      broadcast("app", "state", stateOut());
      // the buff list is kept on disk too, so MWatch shows it after a hub restart, before the page is open again
      const list = JSON.stringify({ preset: body.preset, buffs: (body.buffs || []).map((b) => ({ ...b, cls: "grey", status: "page closed" })) });
      if (list !== lastSavedList) { lastSavedList = list; mkdir(join(DATA, "buffwatch"), { recursive: true }).then(() => writeFile(join(DATA, "buffwatch", "buffs.json"), list)).catch(() => {}); }
      return send(req, res, 200, { ok: true, seq: buffState.seq });
  } })
  .add({ method: "POST", limit: 16 * 1024 * 1024, path: "/api/buffwatch/command", summary: "Write /api/buffwatch/command", handler: async (req, res, c) => {
    const { send } = c;
      const body = c.body;
      const cmd = String(body.cmd || "");
      if (!["record", "stop", "cancel", "test"].includes(cmd)) return send(req, res, 400, { error: "unknown cmd" });
      buffCmd = { id: buffCmd.id + 1, cmd, i: Number.isInteger(body.i) ? body.i : null, at: Date.now() };
      broadcast("page", "command", buffCmd);
      return send(req, res, 200, { ok: true, ...buffCmd });
  } });
const JSON_TYPE = "application/json; charset=utf-8";
export async function routeData(req, res, p, { DATA, send: sendBase, readBody, db }) {
  // 200 answers of the static reference routes may be reused for 60 s (and shown stale for 5 min while revalidating); errors never
  const send = (rq, rs, status, body, type, pre) => {
    if (status === 200 && rq.method === "GET" && STATIC_GET.has(p)) rs.setHeader("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
    return sendBase(rq, rs, status, body, type, pre);
  };
  const rulesFile = join(DATA, "rules", "rules.json");
  if (await dataRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataGetRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataPostRoutes.dispatch(req, res, p, { send, DATA, db }) || await dataMoreRoutes.dispatch(req, res, p, { send, DATA, db })) return true;
  // ---- Maple Watch recordings: frames as PNG files in data/buffwatch/recordings/<session>/, to check and delete by hand ----
  // How the overlays are laid out (shared by the web overlay and MWatch). GET gives the layout, and with ?w=&h= the real rectangles for a window of that size.
  if (p === "/api/vitals/layout") {
    const file = join(DATA, "vitals-layout.json");
    if (req.method === "GET") {
      const L = normalizeLayout(await json(file, {})), w = Math.round(Number(new URL(req.url, "http://x").searchParams.get("w"))), h = Math.round(Number(new URL(req.url, "http://x").searchParams.get("h")));
      return send(req, res, 200, { layout: L, arranged: w >= 200 && h >= 150 && w <= 16000 && h <= 9000 ? arrangeLayout(L, { w, h }) : null });
    }
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 20_000)); if (!body || typeof body !== "object") return send(req, res, 400, { error: "a layout object is required" });
      const prev = normalizeLayout(await json(file, {})), L = normalizeLayout({ ...body, rev: prev.rev + 1 });
      await writeJson(file, L); return send(req, res, 200, { ok: true, layout: L });
    }
  }
  // HP, MP and EXP as the Vitals page reads them from the game window: the newest reading and the EXP numbers, kept for an overlay or another app to read.
  if (p === "/api/vitals/state") {
    if (req.method === "GET") return send(req, res, 200, { ...vitalsState, age: vitalsState.at ? Date.now() - vitalsState.at : null });
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 20_000)), n = (v, hi = 1e15) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(0, Math.min(hi, Number(v))) : null);
      const bar = (b) => (b && n(b.max) ? { cur: n(b.cur), max: n(b.max), pct: Math.round((Math.min(b.cur, b.max) / b.max) * 1000) / 10 } : null);
      const e = body?.exp, st = body?.stats || {};
      vitalsState = { at: Date.now(), sharing: !!body?.sharing, hp: bar(body?.hp), mp: bar(body?.mp), exp: e && n(e.cur) != null ? { cur: n(e.cur), pct: n(e.pct, 100) } : null,
        stats: { gained: n(st.gained), lost: n(st.lost), perHour: n(st.perHour), perHourSession: n(st.perHourSession), remaining: n(st.remaining), etaMs: n(st.etaMs, 1e12), levelSize: n(st.levelSize), levelUps: n(st.levelUps, 1e4), elapsedMs: n(st.elapsedMs, 1e12) } };
      return send(req, res, 200, { ok: true });
    }
  }
  // A trace of every up / not up / gone flip: the watched-area picture at that moment and what the page thought, so a wrong flip can be looked at afterwards.
  if (req.method === "POST" && p === "/api/buffwatch/trace") {
    const body = parseJsonSafe(await readBody(req, 400_000)), dir = join(DATA, "buffwatch", "trace"), safe = (v, n) => String(v ?? "").replace(/[^A-Za-z0-9 _.:%~>-]+/g, "").slice(0, n);
    await mkdir(dir, { recursive: true });
    const at = new Date().toISOString().replace(/[:.]/g, "-"), tag = safe(body?.buff, 30).replace(/ /g, "-"), png = String(body?.png || "").replace(/^data:image\/png;base64,/, "");
    const base = `${at}_${tag}_${safe(body?.from, 8)}-${safe(body?.to, 8)}`.replace(/[%:~>]/g, "");
    if (png && /^[A-Za-z0-9+/=]+$/.test(png) && png.length < 300_000) await writeFile(join(dir, base + ".png"), Buffer.from(png, "base64"));
    await writeFile(join(dir, "trace.jsonl"), JSON.stringify({ t: at, buff: safe(body?.buff, 60), from: safe(body?.from, 80), to: safe(body?.to, 80), file: base + ".png", note: safe(body?.note, 200) }) + "\n", { flag: "a" });
    const files = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort(); for (const f of files.slice(0, Math.max(0, files.length - 400))) await rm(join(dir, f)).catch(() => {});
    return send(req, res, 200, { ok: true });
  }
  // The Maple Watch settings that must survive a browser that forgets them: each buff's hotkey, length and links, small fields only (pictures and recordings are not here).
  if (p === "/api/buffwatch/prefs") {
    const file = join(DATA, "buffwatch", "prefs.json");
    if (req.method === "GET") return send(req, res, 200, await json(file, { presets: [] }));
    if (req.method === "POST") {
      const body = parseJsonSafe(await readBody(req, 100_000)), str = (v, n) => String(v ?? "").slice(0, n), num = (v, hi) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(0, Math.min(hi, Number(v))) : undefined);
      if (!Array.isArray(body?.presets)) return send(req, res, 400, { error: "presets (a list) required" });
      const presets = body.presets.slice(0, 10).map((pr) => ({ name: str(pr?.name, 40), buffs: (Array.isArray(pr?.buffs) ? pr.buffs : []).slice(0, 60).map((b) => ({ name: str(b?.name, 80), hotkey: str(b?.hotkey, 20), off: !!b?.off, duration: num(b?.duration, 86400), countAt: num(b?.countAt, 3600), src: str(b?.src, 10), gameId: num(b?.gameId, 1e9), lvl: num(b?.lvl, 300), durKey: str(b?.durKey, 80) })).filter((b) => b.name) }));
      await writeJson(file, { updated_at: new Date().toISOString(), presets });
      return send(req, res, 200, { ok: true });
    }
  }
  if (req.method === "GET" && p === "/api/buffwatch/arm") return send(req, res, 200, { ...buffArm, press: buffPress });
  // Live link between the Maple Watch page and the MWatch window: the page posts its state, MWatch posts commands the page runs.
  // Server-Sent Events: MWatch gets every state change at once ("state"), the page gets every command at once ("command").
  if (req.method === "GET" && p === "/api/buffwatch/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 1000\n\n");
    const who = new URL(req.url, "http://x").searchParams.get("for") === "page" ? "page" : "app";
    const client = { res, who };
    buffClients.add(client);
    if (who === "app" && buffState.at) res.write(`event: state\ndata: ${JSON.stringify(stateOut())}\n\n`);
    else if (who === "app") { const saved = await json(join(DATA, "buffwatch", "buffs.json"), null); if (saved) res.write(`event: state\ndata: ${JSON.stringify({ ...saved, sharing: false, at: 0, seq: 0, arm: buffArm, press: buffPress })}\n\n`); }
    const ping = setInterval(() => res.write(": ping\n\n"), 15000);
    req.on("close", () => { clearInterval(ping); buffClients.delete(client); });
    return;
  }
  if (req.method === "GET" && p === "/api/buffwatch/state") return send(req, res, 200, { ...buffState, age: buffState.at ? Date.now() - buffState.at : null, arm: buffArm, press: buffPress, apps: [...buffClients].filter((c) => c.who === "app").length });
  if (req.method === "GET" && p === "/api/buffwatch/command") return send(req, res, 200, buffCmd);
  if (req.method === "GET" && p === "/api/alerts") {
    const rules = await json(rulesFile, { rules: [] });
    const scans = await loadScans(DATA);
    const cat = await readCatalog(DATA);
    return send(req, res, 200, evaluateRules(rules.rules, scans, cat.items));
  }
  const refM = p.match(/^[/]api[/]reference[/]([a-z0-9.-]+)[/]([a-z0-9-]+)$/i);
  if (req.method === "GET" && refM) {
    try { return send(req, res, 200, JSON.parse(await readFile(join(DATA, "reference", refM[1], "pages", refM[2] + ".json"), "utf8"))); } catch { return send(req, res, 404, { error: "no such reference page" }); }
  }
  if (req.method === "GET" && (p === "/api/fashion" || p === "/api/fashion-items")) {
    const j = await json(join(DATA, "reference", p === "/api/fashion" ? "fashion-releases.json" : "fashion-items.json"), null);
    return send(req, res, j ? 200 : 404, j || { error: "no msclassicfashion data yet: open msclassicfashion.com/en/mystery with the extension" });
  }
  // The meowdb pages of one crate's items, for the extension to walk (one crate at a time keeps it small).
  if (req.method === "GET" && p === "/api/crate-queue") {
    const idx = await json(join(DATA, "reference", "crate-index.json"), null);
    if (!idx) return send(req, res, 404, { error: "no crate index yet" });
    // per item: the meowdb id and whether its price history is already filed (Windia, full range)
    const mid = db.prepare("SELECT id, meowdb_id FROM items WHERE LOWER(name) = LOWER(?) AND meowdb_id IS NOT NULL LIMIT 1");
    const has = db.prepare("SELECT COUNT(*) AS n FROM daily_prices WHERE item_id = ? AND source = 'meowdb'");
    const scan = (c) => { const todo = [], done = [], missing = []; for (const it of c.items) { const row = mid.get(NAME_ALIAS[it.name] || it.name); if (!row) { missing.push(it.name); continue; } const url = "https://meowdb.com/msclassic/item-db/" + row.meowdb_id; (has.get(row.id).n ? done : todo).push(url); } return { todo, done, missing }; };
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
    const gscan = (g) => { const todo = [], done = []; for (const r of g.rows) { const url = "https://meowdb.com/msclassic/item-db/" + r.meowdb_id; (has.get(r.id).n ? done : todo).push(url); } return { todo, done, missing: [] }; };
    const nC = idx.crates.length;
    const runs = [...idx.crates.map((c, i) => { const s = scan(c); return { i, crate: c.crate, start: c.start, period: c.period ?? null, items: c.items.length, done: s.done.length, todo: s.todo.length, missing: s.missing.length, complete: s.todo.length === 0 && s.missing.length === 0 }; }),
      ...groupRows.map((g, k) => { const s = gscan(g); return { i: nC + k, crate: g.name, start: null, period: null, items: g.rows.length, done: s.done.length, todo: s.todo.length, missing: 0, complete: s.todo.length === 0 }; })];
    const sp = new URL(req.url, "http://x").searchParams, iq = sp.get("i"), i = iq == null ? NaN : Number(iq);
    if (!Number.isInteger(i)) return send(req, res, 200, { crates: runs });
    const isGroup = i >= nC;
    const c = isGroup ? { crate: groupRows[i - nC]?.name, start: null } : idx.crates[i]; if (!c || !c.crate) return send(req, res, 404, { error: "no such crate" });
    const s2 = isGroup ? gscan(groupRows[i - nC]) : scan(c), all = sp.get("all") === "1";
    return send(req, res, 200, { crate: c.crate, start: c.start, urls: all ? [...s2.todo, ...s2.done] : s2.todo, skipped: all ? 0 : s2.done.length, missing: s2.missing });
  }
  // The per-world list the meso.watch page loads (price, spread, trend, sold, asks, history per item), filed as declared fields.
  if (req.method === "POST" && p === "/api/mesowatch/list") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, fileMesoWatchList(db, b)); }
  if (req.method === "POST" && p === "/api/mesowatch/sold") { const b = parseJsonSafe(await readBody(req)); return send(req, res, 200, { ok: true, ...fileMesoWatchSold(db, b.id, b.rows) }); }
  if (req.method === "POST" && p === "/api/aliases/rebuild") return send(req, res, 200, { ok: true, ...rebuildAliases(db) });
  if (req.method === "GET" && p === "/api/aliases") { ensureAliases(db); const q = new URL(req.url, "http://x").searchParams.get("q"); return send(req, res, 200, { total: db.prepare("SELECT COUNT(*) AS n FROM item_aliases").get().n, rows: db.prepare("SELECT a.alias, a.source, i.name AS item FROM item_aliases a JOIN items i ON i.id = a.item_id WHERE ? IS NULL OR a.alias LIKE ? OR i.name LIKE ? ORDER BY i.name LIMIT 200").all(q || null, "%" + (q || "") + "%", "%" + (q || "") + "%") }); }
  return null;
}
