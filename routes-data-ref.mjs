// Reference and coverage read routes (GET): crates, crafting, fashion, buffs, coverage, scan plans.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { oneOf, andWhere } from "./lib/sql-ident.mjs";
import { join } from "node:path";
const TOP_EXPR = "COALESCE(NULLIF(i.site_category, ''), 'Other')", SUB_EXPR = "COALESCE(NULLIF(i.site_sub, ''), NULLIF(i.site_category, ''), 'Other')", SUB_EQ = "AND " + SUB_EXPR + " = ?";
import { dataGaps } from "./lib/rules.mjs";
import { paged } from "../../../shared/node/paging.mjs";
import { isHost, clientAddress } from "../../../shared/node/guard.mjs";
import { readCatalog } from "./routes-catalog.mjs";
import { findItem } from "./lib/aliases.mjs";
import { ownIcons } from "./lib/own-icons.mjs";
import { crateIndexWithPictures, shopsWithPictures } from "./lib/game-pictures.mjs";
import { memo as hubMemo } from "./lib/memo.mjs";
import { buffCatalog } from "./lib/buff-catalog.mjs";
import { json, loadScans, loadCards, referenceEntry, filesVersion } from "./routes-data-lib.mjs";
import { statSync } from "node:fs";
const mtimeOf = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
const JSON_TYPE = "application/json; charset=utf-8";

/** Read routes moved from the if-chain (same answers; docs and size checks come with the table). */
export const dataGetRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/data-gaps", summary: "Items with missing data, paged: ?limit= (500 default, up to 20000 on this PC, 200 elsewhere), ?cursor=; the answer has gaps, total, next_cursor, cards.", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const { value: all } = await hubMemo.getAsync("data-gaps|" + DATA, { ttl: 60000, version: () => filesVersion(db, DATA) }, async () => {
        const cards = await loadCards(DATA);
        return { gaps: dataGaps((await readCatalog(DATA)).items, await loadScans(DATA), cards), cards: cards.size };
      });
      const pg = paged(all.gaps, new URL(req.url, "http://hub"), { loopback: isHost(clientAddress(req)), declared: ["item_id", "name", "missing"], key: "item_id", defaultLimit: 500, maxLoopback: 20000, maxRemote: 200 });
      return send(req, res, 200, { gaps: pg.items, total: pg.total, next_cursor: pg.next_cursor, cards: all.cards });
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
      const q = db.prepare("SELECT id, usual FROM items WHERE LOWER(name) = LOWER(?) ORDER BY (usual IS NOT NULL) DESC LIMIT 1"); const rows = names.map((n) => { const it = q.get(n); return { name: n, id: it?.id ?? null, usual: it?.usual ?? null }; });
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
      const rows = db.prepare(`SELECT i.id, i.meowdb_id, i.game_id FROM items i WHERE (${oneOf(MISSING[field], Object.values(MISSING))}) ${oneOf(all ? "" : SUB_EQ, ["", SUB_EQ])}`).all(...(all ? [] : [grp]));
      return send(req, res, 200, { grp, field, total: rows.length, ids: rows.map((r) => r.id), meowdb_ids: rows.map((r) => r.meowdb_id).filter((x) => x != null), game_ids: rows.map((r) => r.game_id).filter((x) => x != null) });
  } })
  .add({ method: "GET", path: "/api/scan-plan", summary: "What to scan: scrolls or equipment picked by category, class, level, stat and scroll tier, with what the hub already holds for each item.   /api/scan-plan?scope=scrolls|equips&subs=Claw,Gloves&stats=c", handler: async (req, res, c) => {
    const { send, db } = c;
      const sp = new URL(req.url, "http://x").searchParams, list = (k) => String(sp.get(k) || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (sp.get("grp")) {   // the items of one kind (a row of the coverage table) that miss a card, icon, level, class or type
        const grp = sp.get("grp"), byTop = sp.get("by") === "top", rows = db.prepare(`SELECT i.id, i.name, i.meowdb_id FROM items i WHERE ${oneOf(byTop ? TOP_EXPR : SUB_EXPR, [TOP_EXPR, SUB_EXPR])} = ? AND i.meowdb_id IS NOT NULL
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
        FROM items i WHERE ${andWhere(where)} ORDER BY i.site_sub, i.level, i.name LIMIT 3000`).all(...args);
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
    const { send, DATA, db } = c;
      const j = await json(join(DATA, "reference", "crate-index.json"), null);
      return send(req, res, j ? 200 : 404, j ? crateIndexWithPictures(db, j) : { error: "no crate index yet" });
  } })
  .add({ method: "GET", path: "/api/crafting", summary: "Read /api/crafting", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      // one build per file change (the recipes, their ingredients and prices are looked up once, not per request); 20 s at most so a price shows soon
      const file = join(DATA, "reference", "crafting.json");
      const e = await hubMemo.getAsync("crafting:" + DATA, { ttl: 20000, version: () => mtimeOf(file) }, async () => {
        const j = await json(file, null);
        if (!j) return { error: "no crafting data yet: capture meowdb.com/msclassic/crafting with every discipline expanded", __404: true };
        const { cleanRecipe } = await import("./lib/crafting.mjs"); j.recipes = (j.recipes || []).map(cleanRecipe);
        if (db) {
          const memo = new Map(), look = (n) => { if (memo.has(n)) return memo.get(n); const f = findItem(db, n); const r = f ? db.prepare("SELECT id, icon_url, usual FROM items WHERE id = ?").get(f.id) : null; const v = r ? { id: r.id, icon_url: r.icon_url, usual: r.usual } : null; memo.set(n, v); return v; };
          for (const r of j.recipes || []) { const o = look(r.name); if (o) { r.item_id = o.id; r.icon_url = o.icon_url; r.usual = o.usual; } for (const g of r.ingredients || []) { const i = look(g.name); if (i) { g.item_id = i.id; g.icon_url = i.icon_url; g.usual = i.usual; } } }
        }
        return j;
      });
      return send(req, res, e.value.__404 ? 404 : 200, e.text, JSON_TYPE, e.pre);
  } })
  .add({ method: "GET", path: "/api/npc-shops", summary: "Read /api/npc-shops", handler: async (req, res, c) => {
    const { send, DATA, db } = c;
      const file = join(DATA, "reference", "npc-shops.json");
      // the captured titles glue the NPC's name to the role ("SamArmor Seller"): each shop gets npc, role and pictures from the game tables
      const e = await hubMemo.getAsync("npc-shops:" + DATA, { ttl: 600000, version: () => mtimeOf(file) }, async () => { const j = await json(file, null); return j ? shopsWithPictures(db, DATA, j) : { error: "no NPC shop data yet: capture meowdb.com/msclassic/npc-shops and run scripts/build-npc-shops.mjs", __404: true }; });
      return send(req, res, e.value.__404 ? 404 : 200, e.text, JSON_TYPE, e.pre);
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
