// Shared helpers of the hub's data routes: JSON files, saved scans and cards, the reference list. No state lives here.
// Hub routes for rules, alerts, data gaps and meowdb item cards.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { parseJsonSafe } from "../../../shared/node/schema.mjs";
import { fileMesoWatchSold } from "./lib/ingest-mesowatch.mjs";
import { fileMesoWatchList } from "./lib/mesowatch-market.mjs";
import { itemByMeowdbId, fileApiAnswer } from "./lib/meowdb-market.mjs";
import { normalize as normalizeLayout, arrange as arrangeLayout } from "../maple-watch/formulas/vitals-layout.mjs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { writeAtomic } from "../../../shared/node/files.mjs";
import { parseItemCard } from "./lib/item-card.mjs";
import { evaluateRules, dataGaps } from "./lib/rules.mjs";
import { readCatalog } from "./routes-catalog.mjs";
import { upsertItemStats } from "./lib/db.mjs";
import { skillBuild } from "./lib/skill-build.mjs";
import { canonicalKey, createLimiter } from "../maple-watch/formulas/key-send-policy.mjs";

export async function json(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}
export async function writeJson(file, value) {
  await writeAtomic(file, JSON.stringify(value, null, 1) + "\n");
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

export async function loadCards(dataRoot) {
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

/** Changes when a scan is filed or the rules, catalogue or cards are written: the version of answers built from those files. */
export function filesVersion(db, DATA) {
  const at = (...p) => { try { return statSync(join(DATA, ...p)).mtimeMs; } catch { return 0; } };
  let scans = 0; try { scans = db?.prepare("SELECT MAX(id) AS m FROM scans").get()?.m ?? 0; } catch { /* no table */ }
  return [scans, at("rules", "rules.json"), at("catalog", "items.json"), at("reference", "meowdb")].join("|");
}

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
      site_category = CASE WHEN game_id IS NULL AND COALESCE(site_category, '') IN ('', 'Other') AND ? IS NOT NULL THEN ? ELSE site_category END,
      site_sub = CASE WHEN game_id IS NULL AND COALESCE(site_sub, '') IN ('', 'Other') AND ? IS NOT NULL THEN ? ELSE site_sub END,
      level = CASE WHEN game_id IS NULL THEN COALESCE(level, ?) ELSE level END, job = CASE WHEN game_id IS NULL THEN COALESCE(job, ?) ELSE job END,
      meowdb_id = COALESCE(meowdb_id, CASE WHEN (SELECT COUNT(*) FROM items WHERE LOWER(name) = LOWER(?)) <= 1 THEN ? END)
    WHERE meowdb_id = ? OR LOWER(name) = LOWER(?)`).run(card.category || null, card.category || null, card.subtype || null, card.subtype || null, lvl, job, card.name || "", card.item_id, card.item_id, card.name || "");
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
export const STATIC_GET = new Set(["/api/buffs", "/api/buffs/catalog", "/api/crafting", "/api/npc-shops", "/api/looks-catalog", "/api/looks-available", "/api/skills", "/api/crate-index", "/api/reference"]);
export const jsonObj = (key, msg) => (v) => (v && typeof v === "object" && !Array.isArray(v) && (key === "design" ? v.design && typeof v.design === "object" && !Array.isArray(v.design) : true) ? { ok: true, value: v } : { ok: false, error: msg });
export const SKILL_LIMIT = 2 * 1024 * 1024;
/** Reference and design routes on the route table (size limit, body check and the generated API docs come with it). */
