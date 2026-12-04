// Joins the sale pages (which crate ran when, and which outfit sets it could give) with the rates posts (the rate of every item) into:
//   crates: one row per crate run { crate, start, end, prices, items: [{ name, rate }] }
//   items:  one row per item { name, released (the first day any crate with it ran), crates: [...], rate (newest known) }
// Items from a crate stay in the game for good (they can be sold when unworn), so "released" never ends.
export function buildCrateIndex(sales, ratesPages) {
  const crates = sales.filter((s) => s.crate).map((s) => ({ crate: s.title.replace(/ UPDATE$/, "").toLowerCase().replace(/(^|[ '-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace("Founder'S", "Founder's"), title: s.title, start: s.start, end: s.end, prices: s.prices, url: s.url, names: new Set(s.sets.flat()), items: [] }));
  for (const c of crates) {
    // the rates post with the most items in common with this crate's sets is the one for it
    let best = null, score = 0;
    for (const r of ratesPages) { const n = r.items.filter((x) => c.names.has(x.name)).length; if (n > score) { score = n; best = r; } }
    c.rates_url = best?.url ?? null;
    c.items = [...c.names].map((name) => ({ name, rate: best?.items.find((x) => x.name === name)?.rate ?? null }));
    delete c.names;
  }
  const items = new Map();
  for (const c of crates) for (const it of c.items) {
    const o = items.get(it.name.toLowerCase()) || { name: it.name, released: c.start, crates: [], rate: null };
    if (c.start && (!o.released || c.start < o.released)) o.released = c.start;
    o.crates.push(c.crate + " " + (c.start || "").slice(0, 10)); if (it.rate != null) o.rate = it.rate;
    items.set(it.name.toLowerCase(), o);
  }
  return { crates, items: [...items.values()] };
}

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseSalePage } from "./nexon-sales.mjs";
import { parseRatesPage } from "./nexon-rates.mjs";
/** Rebuilds data/reference/crates.json (every sale) and crate-index.json (crate runs and items) from the saved nexon.com pages. */
export function rebuildCrates(DATA) {
  const dir = join(DATA, "reference", "www.nexon.com", "pages");
  if (!existsSync(dir)) return null;
  const sales = new Map(), rates = [];
  for (const f of readdirSync(dir)) {
    let j; try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    const text = j.visible_text || j.text || "";
    if (/news[/]sale[/]/.test(j.url)) for (const s of parseSalePage(text, { url: j.url })) sales.set(s.title + "|" + s.start, s);
    else if (/general-post/.test(j.url)) { const r = parseRatesPage(text, { url: j.url }); if (r) rates.push(r); }
  }
  const list = [...sales.values()];
  // a crate whose sale page lists no outfits (Black Friday) takes its items from its own rates post
  for (const s of list) if (/crate/i.test(s.title) && !s.sets.length) { const r = rates.find((x) => x.title && x.title.replace(/ RATES$/, "") === s.title.replace(/ UPDATE$/, "")); if (r) { s.sets = [r.items.map((i) => i.name)]; s.crate = true; } }
  writeFileSync(join(DATA, "reference", "crates.json"), JSON.stringify({ updated_at: new Date().toISOString(), sales: list }));
  const index = buildCrateIndex(list, rates);
  writeFileSync(join(DATA, "reference", "crate-index.json"), JSON.stringify({ updated_at: new Date().toISOString(), ...index }));
  return { sales: list.length, crates: index.crates.length, items: index.items.length };
}
