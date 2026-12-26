// Keeps the NX Portfolio catalog (data/cash-portfolio-market/catalog.json) in step with the crates Nexon announces. The catalog was built once from meso.watch and
// saved Nexon posts; a new crate (read from nexon.com by the extension and parsed into reference/crate-index.json) had no entry, so the app never showed it.
// For every crate run without one this adds the crate (dates, prices, every item with its Nexon rate) and its items, with the game item id found by name in the
// extracted game data, so the picture and the parameters come from the game files, not from a site.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sameRun } from "./crate-index.mjs";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const ampm = (d) => { const h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, "0"); return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? "AM" : "PM"}`; };
/** "Wednesday, December 16 8:00 AM" (UTC), the same words the catalog uses for older crates. */
const when = (iso) => { const t = String(iso).replace("~", ""), d = new Date(t.length === 16 ? t + ":00Z" : t); return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${ampm(d)}`; };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * @param {any} db @param {string} DATA
 * @returns {{ changed: boolean, added: string[], ambiguous: string[], missing: string[] }}
 */
export function syncCatalogCrates(db, DATA) {
  const out = { changed: false, added: [], ambiguous: [], missing: [] };
  const catFile = join(DATA, "cash-portfolio-market", "catalog.json"), idxFile = join(DATA, "reference", "crate-index.json");
  if (!existsSync(catFile) || !existsSync(idxFile)) return out;
  const cat = JSON.parse(readFileSync(catFile, "utf8")), idx = JSON.parse(readFileSync(idxFile, "utf8"));
  const gameIds = (name) => { try { return db.prepare("SELECT game_id FROM game_items WHERE LOWER(name) = LOWER(?) AND cash = 1 ORDER BY game_id").all(name).map((r) => Number(r.game_id)); } catch { return []; } };
  const startOf = (w, year) => { const m = String(w).match(/([A-Za-z]+) (\d{1,2})/); const mo = m ? MONTHS.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()) : -1; return mo < 0 ? "" : new Date(Date.UTC(year, mo, Number(m[2]))).toISOString().slice(0, 10); };
  if (mergeTwins(cat, startOf)) out.changed = true;
  // a crate is a cash item itself (522xxxx): its own picture from the game files
  const crateIcon = (name) => { try { const r = db.prepare("SELECT game_id FROM game_items WHERE LOWER(name) = LOWER(?) AND game_id BETWEEN 5220000 AND 5229999 ORDER BY game_id LIMIT 1").get(name); return r ? `/data/icons/game/${r.game_id}.png` : null; } catch { return null; } };
  for (const run of idx.crates || []) {
    if (!/crate/i.test(run.crate) || !run.start || !run.items?.length) continue;
    if (cat.crates.some((c) => norm(c.name) === norm(run.crate) && startOf(c.window, Number(run.start.slice(0, 4))) === run.start.slice(0, 10))) continue;
    const id = `${slug(run.crate).replace(/-mystery-fashion-crate$/, "")}-${run.start.slice(5, 10)}`;
    if (cat.crates.some((c) => c.id === id || c.aliases?.includes(id))) continue;
    // the same crate under another name (same opening day, same item codes) is not added a second time
    if (cat.crates.some((c) => startOf(c.window, Number(run.start.slice(0, 4))) === run.start.slice(0, 10) && sameRun({ start: run.start, items: cat.items.filter((x) => x.crates.includes(c.id)) }, { start: run.start, items: run.items }))) continue;
    const one = run.prices?.find((p) => p.qty === 1), bundle = run.prices?.find((p) => p.qty === 11);
    const crate = { id, name: run.crate, label: null, window: run.end ? `${when(run.start)} - ${when(run.end)}` : when(run.start), price_unit: "NX", price_nx: one?.amount ?? null, bundle: 11, price_11_nx: bundle?.amount ?? null, duration: "7 days",
      icon: null, icon_url: null, source_url: run.url || null, rates_url: run.rates_url || null,
      items: run.items.map((i) => ({ name: i.name, rate: i.rate == null ? null : Math.round(i.rate * 1e6) / 1e4, rate_source: "nexon" })) };
    const taken = new Set(cat.items.map((x) => Number(x.code)).filter(Boolean));
    for (const it of run.items) {
      const have = cat.items.find((x) => norm(x.name) === norm(it.name));
      if (have) { if (!have.crates.includes(id)) have.crates.push(id); continue; }
      const ids = gameIds(it.name);
      // two cash items with one name (Santa Hat): the one not already in the catalog, else the newest id; the other is reported
      const pick = ids.find((g) => !taken.has(g)) ?? ids.at(-1) ?? null;
      if (ids.length > 1) out.ambiguous.push(`${it.name} (${ids.join(" / ")}, took ${pick})`);
      if (pick == null) out.missing.push(it.name);
      cat.items.push({ name: it.name, code: pick == null ? null : String(pick).padStart(8, "0"), icon: pick == null ? null : `/data/icons/game/${pick}.png`, crates: [id], nx_price: null, on_sale: true, game_id: pick });
    }
    cat.crates.push(crate); out.added.push(run.crate + " " + run.start.slice(0, 10)); out.changed = true;
  }
  for (const c of cat.crates) { if (c.icon) continue; const icon = crateIcon(c.name); if (icon) { c.icon = icon; out.changed = true; } }
  if (out.changed) { writeFileSync(catFile + ".tmp", JSON.stringify(cat, null, 1) + "\n"); renameSync(catFile + ".tmp", catFile); }
  return out;
}

/** Folds catalog crates that are one crate twice (same window, same item codes) into the first. Items, prices and history are kept; only the second
 * crate row goes, and its id is remembered in `aliases` (a holding filed under it falls back to the item's crate). */
function mergeTwins(cat, startOf) {
  const codes = (id) => cat.items.filter((i) => (i.crates || []).includes(id)).map((i) => i.code || norm(i.name)).sort().join(",");
  const seen = new Map(), keep = [];
  for (const c of cat.crates) {
    const set = codes(c.id), key = set && startOf(c.window, 2000).slice(5) + "|" + set, first = key ? seen.get(key) : null;
    if (!first) { if (key) seen.set(key, c); keep.push(c); continue; }
    first.aliases = [...(first.aliases || []), c.id];
    for (const i of cat.items) if (i.crates?.includes(c.id)) i.crates = [...new Set(i.crates.map((x) => (x === c.id ? first.id : x)))];
  }
  const merged = keep.length < cat.crates.length;
  cat.crates = keep;
  return merged;
}

/**
 * The hub item ids of every item in one crate (by the catalog crate id, for example "holiday-12-16"), so the extension can scan exactly those items even when a site
 * has no filter for the crate yet. Matches by the game item id the catalog holds, else by name among cash items.
 * @param {any} db @param {string} DATA @param {string} crateId
 * @returns {{ crate: string, name: string, items: Array<{ id: number | null, name: string, game_id: number | null, rate: number | null }> } | null}
 */
export function crateItemIds(db, DATA, crateId) {
  const catFile = join(DATA, "cash-portfolio-market", "catalog.json");
  if (!existsSync(catFile)) return null;
  const cat = JSON.parse(readFileSync(catFile, "utf8")), crate = cat.crates.find((c) => c.id === crateId);
  if (!crate) return null;
  const byGame = db.prepare("SELECT id FROM items WHERE game_id = ? ORDER BY id LIMIT 1"), byName = db.prepare("SELECT id FROM items WHERE LOWER(name) = LOWER(?) AND site_category LIKE 'Cash%' ORDER BY id LIMIT 1");
  const items = cat.items.filter((i) => (i.crates || []).includes(crateId)).map((i) => {
    const gid = i.game_id ?? (i.code ? Number(i.code) : null);
    const row = (gid ? byGame.get(gid) : null) ?? byName.get(i.name);
    const rate = crate.items.find((x) => norm(x.name) === norm(i.name))?.rate ?? null;
    return { id: row ? Number(row.id) : null, name: i.name, game_id: gid, rate };
  });
  return { crate: crate.id, name: crate.name, items };
}
