// Wiki data page: what the hub holds per kind of item and per source, how fresh it is, and the scan builder. Numbers come from /api/coverage.
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { esc, fmt, tile, table, bindSort } from "/shared/js/bento.mjs";
import { mountScanBuilder } from "/shared/js/scan-builder.mjs";

const $ = (s, r = document) => r.querySelector(s);
const HOURS = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 3600e3 : null);
const ageText = (iso) => { const h = HOURS(iso); if (h == null || !Number.isFinite(h)) return '<span class="age--stale">never</span>'; const t = h < 1 ? Math.max(1, Math.round(h * 60)) + " min ago" : h < 48 ? Math.round(h) + " h ago" : Math.round(h / 24) + " d ago"; return `<span class="age--${h <= 6 ? "fresh" : h <= 48 ? "aging" : "stale"}">${t}</span>`; };
const cov = (n, total) => { const p = total ? Math.round((n / total) * 100) : 0; return `<span class="cov ${p === 100 ? "cov--full" : p === 0 ? "cov--none" : ""}" title="${fmt(n)} of ${fmt(total)}"><span class="cov__bar"><i style="width:${p}%"></i></span><span class="cov__n">${p}%</span></span>`; };
const sort = { key: "items", dir: -1 };
let DATA = null;

function draw() {
  const g = DATA.groups, tot = DATA.totals.items;
  const sum = (k) => g.reduce((t, r) => t + (r[k] || 0), 0);
  $("#sources").innerHTML = table({ columns: [
    { key: "source", label: "Source", cell: (r) => `<span class="strong">${esc(r.source)}</span><br><span class="muted small">${esc(r.what)}</span>`, value: (r) => r.source },
    { key: "rows", label: "Rows", num: true, cell: (r) => fmt(r.rows), value: (r) => r.rows },
    { key: "last", label: "Last data", cell: (r) => ageText(r.last), value: (r) => r.last || "" },
  ], rows: DATA.sources, sort: { key: "", dir: 1 }, empty: "No data yet." });
  const cols = [
    { key: "grp", label: "Kind of item", cell: (r) => `<span class="strong">${esc(r.grp)}</span>`, value: (r) => r.grp },
    { key: "items", label: "Items", num: true, cell: (r) => fmt(r.items), value: (r) => r.items },
    { key: "icons", label: "Icon", cell: (r) => cov(r.icons, r.items), value: (r) => r.icons / r.items },
    { key: "meowdb_page", label: "meowdb page", cell: (r) => cov(r.meowdb_page, r.items), value: (r) => r.meowdb_page / r.items },
    { key: "history", label: "Long history", cell: (r) => cov(r.history, r.items) + `<br><span class="muted small">${ageText(r.last_history ? r.last_history + "T12:00:00Z" : null)}</span>`, value: (r) => r.history / r.items },
    { key: "cozy_price", label: "cozy.markets price", cell: (r) => cov(r.cozy_price, r.items) + `<br><span class="muted small">${ageText(r.last_cozy)}</span>`, value: (r) => r.cozy_price / r.items },
    { key: "meso_price", label: "meso.watch price", cell: (r) => cov(r.meso_price, r.items) + `<br><span class="muted small">${ageText(r.last_meso)}</span>`, value: (r) => r.meso_price / r.items },
    { key: "listings", label: "Listings", cell: (r) => cov(r.listings, r.items) + `<br><span class="muted small">${ageText(r.last_listings)}</span>`, value: (r) => r.listings / r.items },
    { key: "sales", label: "Sales", cell: (r) => cov(r.sales, r.items), value: (r) => r.sales / r.items },
  ];
  const total = { grp: "All items", items: tot, icons: sum("icons"), meowdb_page: sum("meowdb_page"), history: sum("history"), cozy_price: sum("cozy_price"), meso_price: sum("meso_price"), listings: sum("listings"), sales: sum("sales") };
  $("#coverage").innerHTML = table({ columns: cols, rows: [total, ...g], sort, empty: "No items yet." });
}

async function main() {
  window.__appLoading = true;
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "What the hub holds for every item, from where, and how fresh it is." } });
  $("#page").innerHTML = tile("Sources", '<div id="sources"></div>', { sub: "Latest prices and listings come from cozy.markets and meso.watch; meowdb supplies the long history and fills gaps." }) +
    tile("Coverage by kind of item", '<div id="coverage"></div>', { sub: "Share of items with each kind of data, and when it was last captured. Red = none yet." }) +
    tile("Scan more", '<div id="scan"></div>', { sub: "Pick what you want; the buttons show how much of it is already done." });
  try { DATA = await hub("/api/coverage", { ttl: 0 }); } catch (e) { $("#status").textContent = "The hub is off: " + e.message; loading.done(); return; }
  draw(); bindSort($("#coverage"), sort, draw);
  mountScanBuilder($("#scan"));
  $("#status").textContent = `${fmt(DATA.totals.items)} items`;
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
