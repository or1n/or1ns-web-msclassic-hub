// Gear Scanner (D2): read what the hub already holds from the newest scan of each item in one category, then filter it with no site open:
// level cap, class, price cap, how old the scan and the listing are, and any stats (shared stat filter). Shows the cheapest listings first, the price per stat point and a link to each item.
// The maths (filter, price per point) is shared/js/stat-filter.mjs; the data comes paged from /api/gear/listings.
import { initShell } from "/shared/js/shell.mjs";
import { html, draw } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { bindSort } from "/shared/js/bento.mjs";
import { statFilterView, loadStatFilter, storeStatFilter } from "/shared/js/stat-filter-view.mjs";
import { filterRows, STATS, statOf, pricePerPoint } from "/shared/js/stat-filter.mjs";
import { hubUrl } from "/shared/js/hub.mjs";

initShell({ appId: "gear", defaultNav: "left", defaultShape: "soft", footer: { about: "Reads the newest scan of every item from the hub (nothing is asked of the sites here). Open Sin Builder or the extension to scan more." } });

const KEY = "msclassic.gear.v1", SF_KEY = KEY + ".stats", MAX_ROWS = 20000;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const saved = load();
const S = { cats: [], category: saved.category || "", maxLevel: saved.maxLevel ?? "", job: saved.job || "", maxPrice: saved.maxPrice ?? "", scannedDays: saved.scannedDays ?? "", listedDays: saved.listedDays ?? "",
  rows: [], total: 0, capped: false, loading: false, error: "", loadedAt: 0, sf: loadStatFilter(SF_KEY), sort: { key: "price", dir: 1 } };
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ category: S.category, maxLevel: S.maxLevel, job: S.job, maxPrice: S.maxPrice, scannedDays: S.scannedDays, listedDays: S.listedDays })); } catch { /* blocked */ } };
const JOBS = ["", "Warrior", "Mage", "Bowman", "Thief", "Pirate"];
const fmt = (n) => (n == null ? "–" : Math.round(n).toLocaleString());
const ago = (t) => { const h = (Date.now() - Date.parse(t)) / 36e5; return !Number.isFinite(h) ? "–" : h < 1 ? Math.round(h * 60) + " min" : h < 48 ? Math.round(h) + " h" : Math.round(h / 24) + " d"; };

async function get(path) { const r = await fetch(path); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); }

async function loadCategories() {
  try { S.cats = (await get("/api/gear/categories")).categories || []; if (!S.category && S.cats[0]) S.category = S.cats[0].category; }
  catch (e) { S.error = "The hub is not answering: " + e.message; }
  render();
}

async function scan() {
  if (!S.category) return;
  S.loading = true; S.error = ""; persist(); render();
  try {
    const q = new URLSearchParams({ category: S.category, limit: "1000" });
    for (const [k, v] of [["max_level", S.maxLevel], ["job", S.job], ["max_price", S.maxPrice], ["scanned_days", S.scannedDays], ["listed_days", S.listedDays]]) if (v !== "" && v != null) q.set(k, String(v));
    const rows = []; let cursor = "", total = 0;
    do {
      const j = await get(`/api/gear/listings?${q}${cursor ? "&cursor=" + cursor : ""}`);
      rows.push(...j.items); total = j.total; cursor = j.next_cursor || "";
    } while (cursor && rows.length < MAX_ROWS);
    S.rows = rows; S.total = total; S.capped = rows.length < total; S.loadedAt = Date.now();
  } catch (e) { S.error = "Could not read the scans: " + e.message; }
  S.loading = false; render();
}

const statLine = (r) => STATS.filter(([k]) => k !== "level" && statOf(r, k) !== null && statOf(r, k) !== 0).map(([k, l]) => `${l} ${statOf(r, k)}`).join(" · ");
const field = (label, key, attrs = "") => html`<label class="field"><span class="field__label">${label}</span><input class="input input--num" type="number" min="0" style="inline-size:9ch" .value=${String(S[key])} @change=${(e) => { S[key] = e.target.value; persist(); }}></label>`;

function render() {
  const view = filterRows(S.rows, S.sf.filter);
  const pp = S.sf.perPoint, ppLabel = (STATS.find(([k]) => k === pp) || [0, pp])[1];
  const columns = [
    { key: "icon", label: "", value: () => "", cell: (r) => (r.icon_url ? html`<img src=${hubUrl(r.icon_url)} alt="" width="32" height="32" loading="lazy" decoding="async">` : "") },
    { key: "name", label: "Item" },
    { key: "level", label: "Level", num: true },
    { key: "price", label: "Price", num: true, value: (r) => r.price, cell: (r) => fmt(r.price) },
    ...(pp ? [{ key: "pp", label: `Price per ${ppLabel}`, num: true, value: (r) => { const v = pricePerPoint(r, pp); return v === null ? null : Math.round(v); }, cell: (r) => { const v = pricePerPoint(r, pp); return v === null ? "–" : fmt(v); } }] : []),
    { key: "slots", label: "Slots", num: true, value: (r) => r.stats.slots ?? r.slots ?? null, cell: (r) => r.stats.slots ?? r.slots ?? "–" },
    { key: "stats", label: "Stats", value: (r) => statLine(r), cell: (r) => statLine(r) },
    { key: "usual", label: "Usual", num: true, value: (r) => r.usual ?? null, cell: (r) => fmt(r.usual) },
    { key: "listed", label: "Listed", value: (r) => (r.listed_at ? -Date.parse(r.listed_at) : null), cell: (r) => ago(r.listed_at) },
    { key: "scanned", label: "Scanned", value: (r) => (r.captured_at ? -Date.parse(r.captured_at) : null), cell: (r) => ago(r.captured_at) },
    { key: "link", label: "Open", value: () => "", cell: (r) => html`<a href=${`https://cozy.markets/items/${r.item_id}`} target="_blank" rel="noopener noreferrer">cozy.markets</a>` },
  ];
  draw(html`<div class="stack">
    <section class="tile-surface"><div class="tile__body stack">
      <div class="form-row">
        <label class="field"><span class="field__label">Category</span>
          <select class="select" @change=${(e) => { S.category = e.target.value; persist(); render(); }} .value=${S.category}>${S.cats.map((c) => html`<option value=${c.category}>${c.category} (${c.items} items, ${c.listings.toLocaleString()} listings)</option>`)}</select></label>
        ${field("Level up to", "maxLevel")}
        <label class="field"><span class="field__label">Class</span><select class="select" @change=${(e) => { S.job = e.target.value; persist(); }} .value=${S.job}>${JOBS.map((j) => html`<option value=${j}>${j || "any"}</option>`)}</select></label>
        ${field("Price up to", "maxPrice")}${field("Scanned in the last (days)", "scannedDays")}${field("Listed in the last (days)", "listedDays")}
        <button type="button" class="btn" ?disabled=${S.loading || !S.category} @click=${scan}>${S.loading ? "Reading..." : "Show listings"}</button>
      </div>
      ${statFilterView({ filter: S.sf.filter, perPoint: S.sf.perPoint, saved: S.sf.saved, onFilter: (f) => { S.sf.filter = f; storeStatFilter(SF_KEY, S.sf); render(); }, onPerPoint: (s) => { S.sf.perPoint = s; storeStatFilter(SF_KEY, S.sf); render(); }, onSaved: (l) => { S.sf.saved = l; storeStatFilter(SF_KEY, S.sf); render(); } })}
      ${S.error ? html`<p class="empty" role="alert">${S.error}</p>` : ""}
      <p class="small muted" role="status">${S.loadedAt ? `${view.length.toLocaleString()} of ${S.rows.length.toLocaleString()} listings shown${S.capped ? ` (the first ${S.rows.length.toLocaleString()} of ${S.total.toLocaleString()} by price: tighten the price cap)` : ""}.` : "Pick a category and press Show listings. Nothing is asked of the sites: this reads the scans you already have."}</p>
    </div></section>
    <section class="tile-surface"><div class="tile__body" data-gear-table>${tableView({ columns, rows: view, sort: S.sort, filters: false, rowKey: (r) => r.listing_id, empty: S.loadedAt ? "No listing matches these filters." : "No listings loaded yet." })}</div></section>
  </div>`, document.getElementById("app"));
}
bindSort(document.getElementById("app"), S.sort, render);
render(); loadCategories();
