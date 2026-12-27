// Wiki page: buffs, cash shop, market, crafting, shops and reference pages (split from main.mjs).
import { fmt, meso, ago, bindSort, nxPer1k } from "/shared/js/bento.mjs";
import { html, nothing, draw, fresh, sty } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { nameRole } from "/shared/js/name-role.mjs";
import { filterBar } from "/shared/js/filter-bar.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { readSteps } from "/shared/js/read-steps.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { createSeq } from "./web-logic.mjs";
import { $, advice, empty, failed, get, getStatic, icon, named, redrawView } from "./wiki-items.mjs";
import { fillGapButtons, gapBar } from "./wiki-item.mjs";

// ---------- buffs ----------
const BUFF_COLS = [
  { key: "name", label: "Buff", cell: (r) => named(r) },
  { key: "effects", label: "Effect", cell: (r) => r.effects.map((e) => `${e.label} +${e.value}${e.pct ? "%" : ""}`).join(", "), value: (r) => r.effects[0]?.value ?? 0 },
  { key: "duration_min", label: "Lasts", num: true, cell: (r) => r.duration_min + " min" },
  { key: "price", label: "Market", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") },
  { key: "conflicts_with", label: "Cannot be used with", cell: (r) => r.conflicts_with.join(", ") || "—", value: (r) => r.conflicts_with.length },
  { key: "buy", label: "Shops", cell: (r) => `${r.buy.filter((b) => b.active).length} open / ${r.buy.length}`, value: (r) => r.buy.length },
  { key: "drops", label: "Drops", cell: (r) => `${r.drops.filter((d) => d.active).length} Classic / ${r.drops.length}`, value: (r) => r.drops.length },
];
export async function renderBuffs({ progress } = /** @type {any} */ ({})) {
  const [{ buffs }] = await readSteps([{ label: "buffs and their prices", run: () => get("/api/buffs") }], progress);
  progress?.(0.95, "Drawing the buffs");
  // a buff nobody can buy or loot (GM and inkwell buffs, Cider with no known source) has no market price: it never counts as missing one
  const sold = (b) => !/\b(GM|inkwell)\b/i.test(b.name) && (b.buy.length > 0 || b.drops.length > 0 || b.price != null);
  fresh(tile("Buffs", html`${scanPanel("Buffs", buffs, buffs.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null, sold], ["Duration", (r) => r.duration_min != null]], { names: buffs.map((b) => b.name), no_price: buffs.filter((b) => !sold(b)).map((b) => b.name) })}${tableView({ columns: BUFF_COLS, rows: buffs })}`, { sub: "Inactive shops (not open in this release, COT2) and drops (MSEA, not seen in Classic) are kept and marked, ready for when they open." }), $("#view-buffs"));
}

// ---------- cash shop: crate runs with release dates, prices and every item with its rate ----------
export async function renderCrates({ progress } = /** @type {any} */ ({})) {
  const host = $("#view-crates");
  let idx; try { [idx] = await readSteps([{ label: "crates and their items", run: () => get("/api/crate-index") }], progress); } catch (e) { fresh(tile("Cash shop", failed(e, "Could not read the cash shop", "Open the nexon.com/maplestory sale and rates pages with the Chrome extension to fill it.", renderCrates)), host); return; }
  const day = (d) => { if (!d) return "—"; const x = new Date(d.replace("~", "")); return `${x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} '${String(x.getUTCFullYear()).slice(2)}`; };
  const sc = { key: "start", dir: 1 }, si = { key: "released", dir: 1 };
  const ccols = [
    { key: "crate", label: "Crate", cell: (r) => html`<span class="icon-cell">${icon(r)}${r.url ? html`<a href=${r.url} target="_blank" rel="noopener" title="The official sale page on nexon.com">${r.crate}</a>` : html`<span>${r.crate}</span>`}</span>` }, { key: "rates", label: "Rates", cell: (r) => (r.rates_url ? html`<a href=${r.rates_url} target="_blank" rel="noopener">post</a>` : "—"), value: (r) => (r.rates_url ? 1 : 0) }, { key: "period", label: "Period", num: true, cell: (r) => r.period ?? "—" }, { key: "start", label: "Released", cell: (r) => day(r.start), value: (r) => r.start || "" }, { key: "end", label: "Ended", cell: (r) => day(r.end), value: (r) => r.end || "" },
    { key: "price", label: "Price (1)", num: true, cell: (r) => (r.prices?.[0] ? fmt(r.prices[0].amount) + " NX" : "—"), value: (r) => r.prices?.[0]?.amount ?? 0 },
    { key: "n", label: "Items", num: true, cell: (r) => r.items.length, value: (r) => r.items.length },
    { key: "rated", label: "With a rate", num: true, cell: (r) => r.items.filter((i) => i.rate != null).length, value: (r) => r.items.filter((i) => i.rate != null).length }];
  const icols = [{ key: "name", label: "Item", cell: (r) => named(r) }, { key: "released", label: "Released", cell: (r) => day(r.released), value: (r) => r.released || "" }, { key: "rate", label: "Rate", num: true, cell: (r) => (r.rate != null ? +(r.rate * 100).toFixed(2) + "%" : "—"), value: (r) => r.rate ?? -1 }, { key: "crates", label: "Crates", cell: (r) => r.crates.join(", ") }];
  fresh(html`${tile("Crates", html`<div id="cr-table"></div>`, { sub: "From nexon.com: each crate ran for two weeks (7 days to open afterwards). Items stay in the game for good and can be sold when unworn." })}
    ${tile("Items", html`<div id="ci-table"></div>`, { cls: "ui-defer", sub: `${idx.items.length} items from ${idx.crates.length} crate runs.` })}`, host);
  const panel = scanPanel("Cash shop items", idx.items, idx.items.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null || r.usual != null], ["Level", (r) => r.level != null, (r) => r.level != null]], { names: idx.items.map((i) => i.name) });
  const drawC = () => draw(tableView({ columns: ccols, rows: idx.crates, sort: sc }), $("#cr-table"));
  const drawI = () => draw(html`${panel}${tableView({ columns: icols, rows: idx.items, sort: si })}`, $("#ci-table"));
  drawC(); drawI(); bindSort($("#cr-table"), sc, drawC); bindSort($("#ci-table"), si, drawI);
}

// Market: the whole market per item type, every Cash Shop item with what the hub knows of it (worn, sold, volume, NX rate, forecast),
// what one crate is worth, and which scrolls the sold equips show were used.
export async function renderMarket({ progress } = /** @type {any} */ ({})) {
  const host = $("#view-market");
  // prices are never cached (always read fresh); the three reads run at once and the progress line counts them
  const [t, ci, su] = await readSteps([{ label: "market by type", run: () => get("/api/market-by-type"), optional: true }, { label: "cash shop insights", run: () => get("/api/cash-insights"), optional: true }, { label: "scroll usage", run: () => get("/api/scroll-usage"), optional: true }], progress);
  progress?.(0.95, "Drawing the market tables");
  const pctc = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v}%`);
  const lost = [[t, "the market by item type"], [ci, "the Cash Shop insights"], [su, "the scroll usage"]].filter(([d]) => !d).map(([, what]) => errorBanner({ message: "Could not read " + what, onRetry: () => redrawView("market") }));
  fresh(html`${lost}${tile("By item type", html`<div id="mk-types"></div>`,{ sub: "Every listing and sale cozy.markets has seen, per type. Volume = sold × usual price; sell-through = sold ÷ listed." })}
    ${ci ? tile("Crates", html`<div id="mk-crates"></div>`, { cls: "ui-defer", sub: `What selling one crate's drop leaves on average (drop rate × price now, less the 3% market tax) against its NX price at ${nxPer1k(ci.nx_rate)}, the median of the items sold for NX.` }) : nothing}
    ${ci ? tile("Cash Shop items", html`<div id="mk-cash"></div>`, { cls: "ui-defer", sub: `Worn = characters wearing it (ClassicRank; a worn copy can never be traded). Sold ever = the highest of cozy.markets and meso.watch. Forecast = 30 days, its own trend pulled half way to the Cash Shop average (${pctc(Math.round(ci.avg_growth_d * 1000) / 10)} a day). Advice compares it with the average item.` }) : nothing}
    ${su ? tile("Scrolls used on sold equips", html`<div id="mk-scrolls"></div>`, { cls: "ui-defer", sub: `From ${fmt(su.sales_read)} sales with stats: slots used, and the stat the base item never has split into the most likely scroll tiers.` }) : nothing}`, host);
  const st = { key: "volume", dir: -1 }, sc = { key: "ev_ratio", dir: -1 }, si = { key: "score", dir: -1 }, ss = { key: "used", dir: -1 };
  const typeCols = [{ key: "type", label: "Type" }, { key: "items", label: "Items", num: true }, { key: "listed", label: "Listed ever", num: true, cell: (r) => fmt(r.listed) }, { key: "sold", label: "Sold ever", num: true, cell: (r) => fmt(r.sold) }, { key: "sell_through", label: "Sell-through", num: true, cell: (r) => (r.sell_through == null ? "—" : r.sell_through + "%") }, { key: "volume", label: "Volume", num: true, cell: (r) => meso(r.volume) }, { key: "volume_share", label: "Share", num: true, cell: (r) => r.volume_share + "%" }];
  const crateCols = [{ key: "name", label: "Crate", cell: (r) => named(r, r.name + (r.label ? ` (${r.label})` : "")) }, { key: "price_nx", label: "NX", num: true, cell: (r) => fmt(r.price_nx) }, { key: "ev_meso", label: "Worth of one", num: true, cell: (r) => meso(r.ev_meso) }, { key: "cost_meso", label: "NX in meso", num: true, cell: (r) => (r.cost_meso ? meso(r.cost_meso) : "—") }, { key: "ev_ratio", label: "Worth ÷ cost", num: true, cell: (r) => (r.ev_ratio == null ? "—" : html`<span class=${r.ev_ratio >= 1 ? "is-up" : "is-down"}>${r.ev_ratio}×</span>`) }];
  const cashCols = [{ key: "name", label: "Item", cell: (r) => html`${named(r)}${r.held ? html` <span class="pill pill--ok" title="In your NX Portfolio">×${r.held.qty}</span>` : nothing}` }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "worn", label: "Worn", num: true, cell: (r) => fmt(r.worn ?? "—") }, { key: "worn_7d", label: "Worn 7d", num: true, cell: (r) => fmt(r.worn_7d ?? "—") }, { key: "sold_total", label: "Sold ever", num: true, cell: (r) => fmt(r.sold_total ?? "—") }, { key: "listed_total", label: "Listed ever", num: true, cell: (r) => fmt(r.listed_total ?? "—") }, { key: "volume", label: "Volume", num: true, cell: (r) => (r.volume ? meso(r.volume) : "—") }, { key: "nx_rate", label: "🪙 per 1K NX", num: true, value: (r) => r.nx_rate || null, cell: (r) => (r.nx_rate ? html`${nxPer1k(r.nx_rate)}${r.nx_deal && r.nx_deal !== "fair" ? html` <span class="small">${r.nx_deal}</span>` : nothing}` : "—") }, { key: "predict_pct", label: "30 days", num: true, cell: (r) => pctc(r.predict_pct) }, { key: "score", label: "Advice", num: true, cell: (r) => advice(r) }];
  const scrollCols = [{ key: "scroll", label: "Scroll", cell: (r) => named(r, r.scroll) }, { key: "used", label: "Seen used", num: true }, { key: "on_items", label: "On items", num: true }];
  const dT = () => draw(t ? tableView({ sort: st, rows: t.types || [], columns: typeCols }) : empty("Not read: press Retry above."), $("#mk-types"));
  const dC = () => { if (ci) draw(tableView({ sort: sc, rows: ci.crates, columns: crateCols }), $("#mk-crates")); };
  const dI = () => { if (ci) draw(tableView({ sort: si, rows: ci.items.filter((x) => x.price), columns: cashCols }), $("#mk-cash")); };
  const dS = () => { if (su) draw(su.scrolls.length ? tableView({ sort: ss, rows: su.scrolls, columns: scrollCols }) : empty("No sold equips with stats yet: the cozy.markets history job adds them."), $("#mk-scrolls")); };
  dT(); dC(); dI(); dS();
  bindSort($("#mk-types"), st, dT); if (ci) { bindSort($("#mk-crates"), sc, dC); bindSort($("#mk-cash"), si, dI); } if (su) bindSort($("#mk-scrolls"), ss, dS);
}

// The scan panel for any table: how many rows, and the share of rows that have each field. A row that does not hold a field counts as complete.
// The "Get missing data" button of a scan panel: what it fetches is set by `missing` (see the click handler below).
const missingBtn = (missing) => (missing ? html`<button class="btn btn--sm" data-missing=${missing} type="button">Get missing data</button>` : nothing);
/** @param {string} title @param {any[]} rows @param {number} total @param {any[]} fields @param {string | { names?: string[], ids?: any[], no_price?: string[] }} [missing] */
export function scanPanel(title, rows, total, fields, missing = "") {
  const n = rows.length;
  // `missing` is a scope ({ names } or { ids }) for the per-table buttons, or a word for a source with no automatic fetch (skills);
  // with a scope, icon and price are counted by the hub on the buttons below: no second, different number above them
  const scoped = missing && typeof missing === "object";
  const chips = fields.filter(([label]) => !(scoped && /^(Icon|Price)$/.test(label))).map(([label, has, applies]) => {
    // the real count: rows that have it, of the rows that can have it (rows that cannot are left out, never counted as done)
    const app = applies ? rows.filter(applies).length : n;
    if (!app) return nothing;
    const ok = rows.filter((r) => (!applies || applies(r)) && has(r)).length;
    const pct = Math.round((ok / app) * 100);
    return html`<span class="scan-chip" title=${`${ok} of the ${app} rows that can have it`}><small>${label}</small><b>${pct}%</b><span class="scan-bar"><i ${sty(`width:${pct}%`)}></i></span><small>${fmt(ok)} of ${fmt(app)}</small></span>`;
  });
  if (scoped && n) setTimeout(fillGapButtons, 0);
  return n ? html`<div class="scan-panel" role="status"><div class="scan-panel__head"><b>${title}</b> <span class="muted small">${fmt(n)} of ${fmt(total ?? n)} rows</span> ${scoped ? nothing : missingBtn(missing)}</div><div class="scan-panel__params">${chips}</div>${scoped ? gapBar(missing) : nothing}</div>` : nothing;
}

// ---------- crafting recipes ----------
export async function renderCrafting({ progress } = /** @type {any} */ ({})) {
  const host = $("#view-crafting");
  let d; try { [d] = await readSteps([{ label: "crafting recipes", run: () => getStatic("/api/crafting", () => redrawView("crafting")) }], progress); progress?.(0.95, `Drawing ${d.recipes.length} recipes`); } catch (e) { fresh(tile("Crafting", failed(e, "Could not read the recipes", "Open meowdb.com/msclassic/crafting with every discipline expanded to fill it.", renderCrafting)), host); return; }
  const st = { key: "level", dir: 1 }; let disc = "";
  const cols = [{ key: "name", label: "Recipe", cell: (r) => named(r) }, { key: "discipline", label: "Discipline" }, { key: "kind", label: "Kind" }, { key: "level", label: "Level", num: true }, { key: "exp", label: "EXP", num: true },
    { key: "ingredients", label: "Ingredients", cell: (r) => r.ingredients.map((x, i) => html`${i ? html`<br>` : nothing}<span class="icon-cell icon-cell--sm">${icon(x, "icon-sm")}${x.name} ×${x.qty}</span>`), value: (r) => r.ingredients.length }, { key: "cost", label: "Fee", num: true, cell: (r) => (r.cost != null ? meso(r.cost) : "—") }];
  const drawT = () => { const rs = d.recipes.filter((r) => !disc || r.discipline === disc); draw(html`${scanPanel(disc || "All recipes", rs, d.recipes.length, [["Icon", (r) => !!r.icon_url], ["Ingredients with icon", (r) => r.ingredients.every((x) => x.icon_url), (r) => r.ingredients.length > 0], ["Fee", (r) => r.cost != null]], { names: [...new Set(rs.flatMap((r) => [r.name, ...r.ingredients.map((x) => x.name)]))] })}${tableView({ columns: cols, rows: rs, sort: st })}`, $("#cf-table")); };
  const discs = ["", ...new Set(d.recipes.map((r) => r.discipline))];
  const drawD = () => draw(html`${discs.map((x) => html`<button type="button" class=${`chip-btn${x === disc ? " is-on" : ""}`} data-disc=${x} aria-pressed=${String(x === disc)}>${x || "All"}</button>`)}`, $("#cf-disc"));
  fresh(tile("Crafting recipes", html`<div class="chips-row" id="cf-disc"></div><div id="cf-table"></div>`, { sub: `${d.recipes.length} recipes (level 10 is not open yet). Source: meowdb.` }), host);
  drawD(); drawT(); bindSort($("#cf-table"), st, drawT);
  $("#cf-disc").addEventListener("click", (e) => { const b = /** @type {any} */ (e.target).closest("[data-disc]"); if (!b) return; disc = b.dataset.disc; drawD(); drawT(); });
}

// ---------- NPC shops ----------
export async function renderShops({ progress } = /** @type {any} */ ({})) {
  const host = $("#view-shops");
  // one request: the hub adds each line's picture and each shop's NPC, role and picture (static data: the saved copy draws at once)
  let d; try { [d] = await readSteps([{ label: "NPC shops", run: () => getStatic("/api/npc-shops", () => redrawView("shops")) }], progress); progress?.(0.95, "Drawing the shop lines"); } catch (e) { fresh(tile("NPC shops", failed(e, "Could not read the shops", "Open meowdb.com/msclassic/npc-shops with the extension to fill it.", renderShops)), host); return; }
  const rows = d.shops.flatMap((s, k) => s.items.map((it) => ({ item: it.name, icon_url: it.icon_url || null, price: it.price, rank: it.rank || "—", keeper: k, npc: s.npc, role: s.role, npc_icon: s.npc_icon, town: s.town, map: s.map, open: s.active })));
  const keeper = (r) => nameRole({ name: r.npc, role: r.role, icon: r.npc_icon }, { size: 40 });
  const st = { key: "item", dir: 1 };
  const itemCols = [{ key: "item", label: "Item", cell: (r) => named(r, r.item) }, { key: "price", label: "Price", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") }, { key: "rank", label: "Needs" }];
  const cols = [...itemCols, { key: "npc", label: "NPC", cell: keeper }, { key: "town", label: "Town" }, { key: "map", label: "Map" }];
  // filters: citizenship shops (the item needs a citizenship grade) or regular ones, the town, and one NPC (their whole shop)
  /** @type {Record<string, string>} */ let f = {};
  const towns = [...new Set(rows.map((r) => r.town).filter(Boolean))].sort();
  const npcOptions = towns.map((t) => ({ group: t, options: d.shops.map((s, k) => ({ s, k })).filter((x) => x.s.town === t).map((x) => [String(x.k), x.s.role ? `${x.s.npc}: ${x.s.role}` : x.s.npc]) }));
  const defs = [
    { key: "npc", label: "NPC (whole shop)", type: "select", any: "All NPCs", options: npcOptions },
    { key: "town", label: "Area (town)", type: "select", any: "All areas", options: towns.map((t) => [t, t]) },
    { key: "kind", label: "Kind of shop", type: "select", any: "All", options: [["citizen", "Citizenship"], ["regular", "Regular"]] },
  ];
  const drawT = () => {
    const one = f.npc != null ? d.shops[Number(f.npc)] : null;
    // one NPC picked: the whole shop, whatever the other filters say
    const shown = rows.filter((r) => (one ? r.keeper === Number(f.npc) : (!f.kind || (f.kind === "citizen" ? r.rank !== "—" : r.rank === "—")) && (!f.town || r.town === f.town)));
    draw(filterBar({ filters: defs, values: f, label: "Shop filters", onChange: (v) => { f = v.npc != null && v.npc !== f.npc ? { npc: v.npc } : v; drawT(); } }), $("#sh-filters"));
    draw(html`${one ? html`<div class="cluster">${nameRole({ name: one.npc, role: one.role, icon: one.npc_icon }, { size: 64 })}<span class="muted small">${one.town}, ${one.map}. ${shown.length} items.</span></div>` : scanPanel(f.kind === "citizen" ? "Citizenship shops" : f.kind === "regular" ? "Regular shops" : "All shops", shown, rows.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null], ["Needs (citizenship)", (r) => r.rank !== "—", () => f.kind === "citizen"]], { names: [...new Set(shown.map((r) => r.item))] })}${tableView({ columns: one ? itemCols : cols, rows: shown, sort: st, filters: false })}`, $("#sh-table"));
    $("#sh-count").textContent = `${shown.length} items shown`;
  };
  fresh(tile("NPC shops", html`<div id="sh-filters"></div><span id="sh-count" class="small muted" role="status"></span><div id="sh-table"></div>`, { sub: `${rows.length} items in ${d.shops.length} shops. “Needs” is the citizenship grade (in the shop's own town).` }), host);
  drawT(); bindSort($("#sh-table"), st, drawT);
}

// ---------- reference pages ----------
const REF_COLS = [{ key: "title", label: "Page", cell: (r) => html`<a href="#" data-ref=${`${r.site}/${r.slug}`}>${r.title || r.slug}</a>` }, { key: "site", label: "Site" }, { key: "chars", label: "Text", num: true, cell: (r) => fmt(r.chars) + " chars" }, { key: "sources", label: "Scripts / styles", num: true }, { key: "captured_at", label: "Captured", cell: (r) => ago(r.captured_at) }];
export async function renderReference({ progress } = /** @type {any} */ ({})) {
  const [{ pages }] = await readSteps([{ label: "reference pages", run: () => get("/api/reference") }], progress);
  const host = $("#view-reference");
  fresh(html`${tile("Reference pages", tableView({ columns: REF_COLS, rows: pages }), { sub: "Pages captured from other sites with the Chrome extension: readable text, headings, and every script and stylesheet." })}<div id="ref-view"></div>`, host);
  if (host.dataset.bound) return; host.dataset.bound = "1";   // the view is drawn again each time it opens: one listener
  host.addEventListener("click", (e) => { const a = /** @type {any} */ (e.target).closest("[data-ref]"); if (!a) return; e.preventDefault(); openReference(a.dataset.ref); });
}
const refSeq = createSeq();
async function openReference(ref) {
  const mine = refSeq.next(), [site, slug] = ref.split("/");
  draw(html`<p class="muted small" role="status">Reading ${slug}…</p>`, $("#ref-view"));
  try {
    const j = await get(`/api/reference/${site}/${slug}`);
    if (!refSeq.current(mine)) return;
    draw(tile(j.title || slug, html`<p class="small"><a href=${j.url} target="_blank" rel="noopener">${j.url}</a> · captured ${ago(j.captured_at)} · ${j.sources.length} scripts / styles saved in <code>${j.capture_dir}</code></p><pre class="ref-text">${j.text}</pre>`), $("#ref-view"));
    $("#ref-view").scrollIntoView({ behavior: "smooth" });
  } catch (e) { if (refSeq.current(mine)) draw(errorBanner({ message: "Could not read the page", error: e, onRetry: () => openReference(ref) }), $("#ref-view")); }
}
