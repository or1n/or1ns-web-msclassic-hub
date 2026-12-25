// Joins the sale pages (which crate ran when, and which outfit sets it could give) with the rates posts (the rate of every item) into:
//   crates: one row per crate run { crate, start, end, prices, items: [{ name, rate }] }
//   items:  one row per item { name, released (the first day any crate with it ran), crates: [...], rate (newest known) }
// Items from a crate stay in the game for good (they can be sold when unworn), so "released" never ends.
const bare = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, "");
/** Two runs are one crate when they open on the same day and hold mostly (80%) the same items, whatever each site calls it. */
export function sameRun(a, b) {
  if (!a.start || String(a.start).slice(0, 10) !== String(b.start).slice(0, 10)) return false;
  const code = (i) => (i.game_id ? "#" + i.game_id : bare(i.name));
  const names = new Set(a.items.map((i) => bare(i.name))), codes = new Set(a.items.map(code)), small = Math.min(a.items.length, b.items.length);
  return small > 0 && b.items.filter((i) => codes.has(code(i)) || names.has(bare(i.name))).length >= 0.8 * small;
}
export function buildCrateIndex(sales, ratesPages) {
  const crates = sales.filter((s) => s.crate).map((s) => ({ crate: s.title.replace(/ UPDATE$/, "").toLowerCase().replace(/(^|[ '-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace("Founder'S", "Founder's"), title: s.title, start: s.start, end: s.end, prices: s.prices, url: s.url, names: new Set(s.sets.flat()), items: [] }));
  for (const c of crates) {
    // the rates post with the most items in common with this crate's sets is the one for it
    let best = null, score = 0;
    for (const r of ratesPages.filter((x) => !x.own || x.own === c.url)) { const n = r.items.filter((x) => c.names.has(x.name)).length; if (n > score) { score = n; best = r; } }
    c.rates_url = best?.url ?? null;
    // the sale page lists outfits as "A, B and C", so a name that itself holds " and " (Preppy Red and White) arrives in two pieces: the rates post has the real names
    if (best) {
      const real = new Set(best.items.map((x) => x.name)), parts = [...c.names], fixed = new Set();
      for (let i = 0; i < parts.length; i++) { const joined = i + 1 < parts.length ? `${parts[i]} and ${parts[i + 1]}` : ""; if (joined && !real.has(parts[i]) && real.has(joined)) { fixed.add(joined); i++; } else fixed.add(parts[i]); }
      c.names = fixed;
    }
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
    if (/news[/]sale[/]/.test(j.url)) {
      for (const s of parseSalePage(text, { url: j.url })) sales.set(s.title + "|" + s.start, s);
      const own = parseRatesPage(text, { url: j.url }); if (own) rates.push({ ...own, own: j.url });   // a rates table on the sale page itself rates only that page's crates
    }
    else if (/general-post/.test(j.url)) { const r = parseRatesPage(text, { url: j.url }); if (r) rates.push(r); }
  }
  const list = [...sales.values()];
  // a crate whose sale page lists no outfits (Black Friday) takes its items from its own rates post
  for (const s of list) if (/crate/i.test(s.title) && !s.sets.length) { const r = rates.find((x) => x.title && x.title.replace(/ RATES$/, "") === s.title.replace(/ UPDATE$/, "")); if (r) { s.sets = [r.items.map((i) => i.name)]; s.crate = true; } }
  writeFileSync(join(DATA, "reference", "crates.json"), JSON.stringify({ updated_at: new Date().toISOString(), sales: list }));
  const index = buildCrateIndex(list, rates);
  // rates Nexon no longer shows (it edits one post for the current crate) come from the NX Portfolio's catalog (meso.watch and saved Nexon posts)
  try {
    const cat = JSON.parse(readFileSync(join(DATA, "cash-portfolio-market", "catalog.json"), "utf8"));
    const startOf = (w, year) => { const m = String(w).match(/([A-Za-z]+) (\d{1,2})/); return m ? new Date(Date.UTC(year, ["january","february","march","april","may","june","july","august","september","october","november","december"].indexOf(m[1].toLowerCase()), Number(m[2]))).toISOString().slice(0, 10) : null; };
    const key = (n) => String(n).replace(/\.\s+All .*$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/and/g, " ").replace(/\s+/g, " ").trim();
    const toks = (n) => new Set(key(n).split(" ").filter((w) => w && w !== "or"));
    const sub = (a, b) => a.size >= 3 && [...a].every((w) => b.has(w));
    const near = (list, name) => list.find((x) => key(x.name) === key(name)) || list.find((x) => sub(toks(name), toks(x.name)) || sub(toks(x.name), toks(name))) || list.find((x) => { const a = key(x.name), b = key(name); return a.length > 8 && b.length > 8 && (a.startsWith(b) || b.startsWith(a)); });
    for (const c of index.crates) {
      const cc = cat.crates.find((x) => key(x.name) === key(c.crate) && startOf(x.window, Number((c.start || "").slice(0, 4))) === (c.start || "").slice(0, 10));
      if (!cc) continue;
      c.catalog_id = cc.id;
      for (const it of c.items) {
        const m = near(cc.items, it.name);
        if (m && it.rate == null && m.rate != null) { it.rate = m.rate / 100; it.rate_source = m.rate_source || "catalog"; } else if (it.rate != null) it.rate_source = "nexon";
      }
      for (const m of cc.items) if (!near(c.items, m.name)) c.items.push({ name: m.name, rate: m.rate != null ? m.rate / 100 : null, rate_source: m.rate_source || "catalog" });
    }
    index.items = [];
    const map = new Map();
    for (const c of index.crates) for (const it of c.items) { it.name = it.name.replace(/\.\s+All .*$/i, ""); const o = map.get(key(it.name)) || { name: it.name, released: c.start, crates: [], rate: null }; if (c.start && (!o.released || c.start < o.released)) o.released = c.start; o.crates.push(c.crate + " " + (c.start || "").slice(0, 10)); if (it.rate != null) o.rate = it.rate; map.set(key(it.name), o); }
    index.items = [...map.values()];
    for (const c of index.crates) c.rates_missing = c.items.filter((it) => it.rate == null).map((it) => it.name);
  } catch { /* the catalog is optional */ }
  // msclassicfashion.com has every crate exactly (dates, period number, offers, each reward with its rate and game id): it takes over the dates and rates
  try {
    const fr = JSON.parse(readFileSync(join(DATA, "reference", "fashion-releases.json"), "utf8"));
    const NAME = (c) => (c.id === "founder" ? "Founder's Mystery Fashion Crate" : c.id.startsWith("holiday") ? "Holiday Mystery Fashion Crate" : c.id === "aurora" ? "Aurora Mystery Fashion Crate" : c.id === "halloween" ? "Halloween Mystery Fashion Crate" : c.id.startsWith("black-friday") ? "Black Friday Mystery Fashion Crate" : "Mystery Fashion Crate");
    const keyN = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    for (const f of fr.crates) {
      const day = String(f.opensOn).slice(0, 10);
      let run = index.crates.find((c) => keyN(c.crate) === keyN(NAME(f)) && (c.start || "").slice(0, 10) === day);
      const asRun = { start: f.opensOn, items: f.rewards.map((r) => ({ name: r.name, game_id: r.resourceId })) };
      run ??= index.crates.find((c) => !c.fashion_id && sameRun(c, asRun));   // the same crate under another name is one run
      if (!run) { run = { crate: NAME(f), title: NAME(f), items: [], prices: [] }; index.crates.push(run); }
      Object.assign(run, { crate: NAME(f), fashion_id: f.id, period: f.period, start: f.opensOn, end: f.closesAt, currency: f.currency, duration_days: f.durationDays, prices: f.offers.map((o) => ({ qty: o.quantity, currency: f.currency === "stamp" ? "Aurora Stamps" : "NX", amount: o.price, was: null })), rates_url: f.rateSource || run.rates_url, url: f.source || run.url });
      run.items = f.rewards.map((r) => ({ name: r.name, rate: r.rate, rate_source: "nexon", game_id: r.resourceId }));
      run.rates_missing = [];
    }
    index.crates.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const map = new Map();
    for (const c of index.crates) for (const it of c.items) { const k = keyN(it.name); const o = map.get(k) || { name: it.name, released: c.start, crates: [], rate: null, game_id: it.game_id ?? null }; if (c.start && (!o.released || c.start < o.released)) o.released = c.start; o.crates.push(c.crate + " " + String(c.start).slice(0, 10)); if (it.rate != null) o.rate = it.rate; map.set(k, o); }
    index.items = [...map.values()];
  } catch { /* no msclassicfashion data yet */ }
  writeFileSync(join(DATA, "reference", "crate-index.json"), JSON.stringify({ updated_at: new Date().toISOString(), ...index }));
  return { sales: list.length, crates: index.crates.length, items: index.items.length };
}
