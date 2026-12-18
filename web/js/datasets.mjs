// Wiki data: every dataset the hub serves, each with what it is and a viewer (first rows as a table, opened on demand).
// Endpoints that need an item take an id. Kept next to the routes list: add a line here when a route is added.
import { fmt } from "/shared/js/bento.mjs";
import { html, nothing, draw as render } from "/shared/js/view.mjs";

/** @type {[string, [string, string, string?][]][]} */
export const DATASETS = [
  ["Items and catalog", [
    ["/api/items", "Every item the hub knows: name, icon, category"],
    ["/api/catalog", "The item catalog used by the apps"],
    ["/api/hub/items", "Items with their fields, page by page"],
    ["/api/hub/tree", "Categories as a tree with counts"],
    ["/api/categories", "Categories and sub categories"],
    ["/api/aliases", "Other names an item goes by"],
    ["/api/external-ids", "Ids on other sites (meowdb, cozy, meso.watch)"],
    ["/api/equip", "Equipment stats and requirements"],
    ["/api/item-stats", "Stats read per item"],
    ["/api/scanned-items", "Items scanned and when"],
    ["/api/icons/missing", "Items still without an icon"],
    ["/api/icons/meowdb-needed", "Items without an MSClassic (meowdb) icon yet"],
    ["/api/items/lookup?q=", "Find an item by name", "q"],
    ["/api/variants?id=", "Variants of one item", "id"],
  ]],
  ["Prices and market", [
    ["/api/market/latest", "Latest market numbers per item"],
    ["/api/prices/list", "Price list per item and source"],
    ["/api/prices?id=", "Prices of one item", "id"],
    ["/api/listings?id=", "Listings of one item", "id"],
    ["/api/history?item_id=", "Snapshots and sales of one item", "item_id"],
    ["/api/price-by-stat?id=", "Price by stat roll of one item", "id"],
    ["/api/scroll-prices", "Scroll prices with availability (snapshot, sales, n)"],
    ["/api/scroll-usage", "Which scrolls were used on sold items"],
    ["/api/meso-prices", "Meso price over time"],
    ["/api/market-by-type", "Market totals per item type"],
    ["/api/market-calibration", "Priors and survival used to read listings"],
    ["/api/inflation", "Inflation, baskets, crate forecast, look-alike model"],
    ["/api/forecast?all=1", "Look-alike 30-day forecast per item"],
    ["/api/cash-insights", "NX Portfolio insights per cash item"],
    ["/api/worn", "Items worn by ranked characters"],
    ["/api/megaphone", "Megaphone messages read"],
    ["/api/rate-limits", "Sites that told the extension to slow down"],
    ["/api/pace", "The extension's learned pace per site"],
  ]],
  ["Crates and fashion", [
    ["/api/crates", "Crate sales and their dates"],
    ["/api/crate-index", "Crates and the items in them"],
    ["/api/crate-queue", "Crates waiting to be read"],
    ["/api/fashion", "Fashion crates and beauty"],
    ["/api/fashion-items", "Fashion items"],
    ["/api/looks-catalog", "Hair, face and skin looks"],
    ["/api/looks-available", "Looks you can get now"],
  ]],
  ["Game data", [
    ["/api/jobs", "Jobs and their skills"],
    ["/api/skills", "Skills with levels and effects"],
    ["/api/skill-build?job=Assassin&level=50", "SP and skills per job for a character"],
    ["/api/buffs", "Buffs, potions and food with lengths"],
    ["/api/crafting", "Crafting recipes"],
    ["/api/crafting/ingredients", "Crafting ingredients with prices"],
    ["/api/npc-shops", "NPC shops and the cheapest place per item"],
    ["/api/reference", "Reference pages"],
    ["/api/rules", "Game rules the apps use"],
  ]],
  ["Hub and scans", [
    ["/api/overview", "Counts: items, icons, scans, prices"],
    ["/api/db/summary", "Rows per table"],
    ["/api/db/latest", "Latest scans"],
    ["/api/coverage", "What we hold per kind of item and source"],
    ["/api/hub/gaps", "Fields still missing"],
    ["/api/scan-plan", "What to scan next"],
    ["/api/scan-plan?gap=listings", "Items whose last scan saved no listings while the market showed 3+ listed (scan again)"],
    ["/api/sources", "Sources and when each was read"],
    ["/api/buffwatch/sessions", "Maple Watch sessions"],
    ["/api/buffwatch/state", "Maple Watch now"],
    ["/api/overlay", "MWatch overlay design"],
    ["/api/version", "The hub process"],
  ]],
];

// the first list in the answer becomes the table
function rowsOf(j) {
  if (Array.isArray(j)) return j;
  for (const v of Object.values(j || {})) if (Array.isArray(v) && v.length) return v;
  for (const v of Object.values(j || {})) if (v && typeof v === "object" && !Array.isArray(v)) { const e = Object.entries(v); if (e.length && e.every(([, x]) => x && typeof x === "object")) return e.map(([k, x]) => ({ key: k, ...x })); }
  return j && typeof j === "object" ? Object.entries(j).map(([key, value]) => ({ key, value })) : [];
}
const cell = (v) => v == null ? "" : typeof v === "object" ? JSON.stringify(v).slice(0, 120) : /^(\/|https?:).*\.(png|gif|webp)(\?|$)/.test(String(v)) ? html`<img src=${v} alt="" width="24" height="24">` : String(v).slice(0, 120);

function view(rows, total) {
  const cols = [...new Set(rows.slice(0, 50).flatMap((r) => (r && typeof r === "object" ? Object.keys(r) : ["value"])))].slice(0, 12);
  const body = rows.slice(0, 100).map((r) => html`<tr>${cols.map((c) => html`<td>${cell(r && typeof r === "object" ? r[c] : r)}</td>`)}</tr>`);
  return html`<p class="small muted">${fmt(total)} rows${total > 100 ? ", first 100 shown" : ""}</p><div class="table-wrap"><table class="table table--compact"><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function mountDatasets(host) {
  render(DATASETS.map(([grp, list]) => html`<div data-collapse=${"ds-" + grp}><h3>${grp}</h3>${list.map(([url, what, param]) => html`<details class="ds"><summary><code>${url.split("?")[0]}</code> ${what}</summary>${param ? html`<label class="small">${param} <input data-ds-param size="18"></label> ` : nothing}<button type="button" class="btn btn--sm" data-ds=${url}>Show</button><div data-ds-out></div></details>`)}</div>`), host);
  host.addEventListener("click", async (e) => {
    const b = /** @type {any} */ (e.target).closest("[data-ds]"); if (!b) return;
    const box = b.closest("details"), out = box.querySelector("[data-ds-out]"), p = box.querySelector("[data-ds-param]");
    const url = b.dataset.ds + (p ? encodeURIComponent(p.value.trim()) : "");
    render(html`<p class="small muted">Loading ${url}…</p>`, out);
    try { const r = await fetch(url); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); const rows = rowsOf(j); render(view(rows, rows.length), out); }
    catch (err) { render(html`<p class="small neg">${err.message}</p>`, out); }
  });
  host.addEventListener("toggle", (e) => { const d = e.target; if (d.open && !d.querySelector("[data-ds-param]") && !d.querySelector("table")) d.querySelector("[data-ds]")?.click(); }, true);
}
