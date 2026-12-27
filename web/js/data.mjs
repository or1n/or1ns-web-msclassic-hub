import { keepPosition } from "/shared/js/keep-position.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";
drawWikiNav(document.querySelector(".hub-tabs"), "scanning");
// Wiki data page: what the hub holds per kind of item and per source, how fresh it is, and the scan builder. Numbers come from /api/coverage.
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub, hubPost, getNewData } from "/shared/js/hub.mjs";
import { fmt, bindSort } from "/shared/js/bento.mjs";
import { html, draw as paint, sty } from "/shared/js/view.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { freshnessBadge } from "/shared/js/data-states.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { mountScanBuilder } from "/shared/js/scan-builder.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { mountDatasets } from "./datasets.mjs";
import { enableCollapse } from "/shared/js/collapse.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
const $ = (s, r = document) => r.querySelector(s);
const HOURS = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 3600e3 : null);
const ageText = (iso) => { const h = HOURS(iso); if (h == null || !Number.isFinite(h)) return html`<span class="age--stale">never</span>`; const t = h < 1 ? Math.max(1, Math.round(h * 60)) + " min ago" : h < 48 ? Math.round(h) + " h ago" : Math.round(h / 24) + " d ago"; return html`<span class=${`age--${h <= 6 ? "fresh" : h <= 48 ? "aging" : "stale"}`}>${t}</span>`; };
const cov = (n, total) => { const p = total ? Math.round((n / total) * 100) : 0; return html`<span class=${`cov ${p === 100 ? "cov--full" : p === 0 ? "cov--none" : ""}`} title=${`${fmt(n)} of ${fmt(total)}`}><span class="ui-bar ui-bar--sm ui-bar--pill ui-bar--faint"><i ${sty(`width:${p}%`)}></i></span><span class="cov__n">${p}%</span></span>`; };
const gap = (r, field) => { const bar = cov(r[field], r.items); return r[field] >= r.items ? bar : html`<button type="button" class="cov-btn" data-gap=${field} data-grp=${r.grp} title=${`Get the ${fmt(r.items - r[field])} missing`}>${bar}</button>`; };
const aged = (bar, iso) => html`${bar}<br><span class="muted small">${ageText(iso)}</span>`;
const FILL = new Map();   // the "Get missing" button of each kind of item while it works: { label, busy }
const sort = { key: "items", dir: -1 };
const JOB_WAIT_MS = 6 * 3600e3;   // one job holds every id, so it may run for hours
let DATA = null;

function draw() { return keepPosition(document.body, drawNow); }
function drawNow() {
  const g = DATA.groups, tot = DATA.totals.items;
  const sum = (k) => g.reduce((t, r) => t + (r[k] || 0), 0);
  paint(tableView({ columns: [
    { key: "source", label: "Source", cell: (r) => html`<span class="strong">${r.source}</span><br><span class="muted small">${r.what}</span>`, value: (r) => r.source },
    { key: "rows", label: "Rows", num: true, cell: (r) => fmt(r.rows), value: (r) => r.rows },
    { key: "last", label: "Last data", cell: (r) => (r.last ? freshnessBadge({ updatedAt: r.last, staleAfterMs: 7 * 864e5 }) : html`<span class="muted">never</span>`), value: (r) => r.last || "" },
  ], rows: DATA.sources, sort: { key: "", dir: 1 }, empty: "No data yet." }), $("#sources"));
  const cols = [
    { key: "grp", label: "Kind of item", cell: (r) => html`<span class="strong">${r.grp}</span>`, value: (r) => r.grp },
    { key: "items", label: "Items", num: true, cell: (r) => fmt(r.items), value: (r) => r.items },
    { key: "icons", label: "Icon", cell: (r) => gap(r, "icons"), value: (r) => r.icons / r.items },
    { key: "meowdb_page", label: "meowdb page", cell: (r) => gap(r, "meowdb_page"), value: (r) => r.meowdb_page / r.items },
    { key: "history", label: "Long history", cell: (r) => aged(gap(r, "history"), r.last_history ? r.last_history + "T12:00:00Z" : null), value: (r) => r.history / r.items },
    { key: "cozy_price", label: "cozy.markets price", cell: (r) => aged(gap(r, "cozy_price"), r.last_cozy), value: (r) => r.cozy_price / r.items },
    { key: "meso_price", label: "meso.watch price", cell: (r) => aged(gap(r, "meso_price"), r.last_meso), value: (r) => r.meso_price / r.items },
    { key: "listings", label: "Listings", cell: (r) => aged(gap(r, "listings"), r.last_listings), value: (r) => r.listings / r.items },
    { key: "sales", label: "Sales", cell: (r) => gap(r, "sales"), value: (r) => r.sales / r.items },
    { key: "has_type", label: "Type", title: "Source: game files", cell: (r) => gap(r, "has_type"), value: (r) => r.has_type / r.items },
    { key: "has_level", label: "Level", title: "Source: game files", cell: (r) => gap(r, "has_level"), value: (r) => r.has_level / r.items },
    { key: "has_job", label: "Class", title: "Source: game files", cell: (r) => gap(r, "has_job"), value: (r) => r.has_job / r.items },
    { key: "has_game_id", label: "Game id", title: "Source: game files", cell: (r) => gap(r, "has_game_id"), value: (r) => r.has_game_id / r.items },
    { key: "has_card", label: "Drop table (meowdb)", title: "Drops and chances from the meowdb card; Cash Shop items drop from nothing and count as done", cell: (r) => gap(r, "has_card"), value: (r) => r.has_card / r.items },
    { key: "fill", label: "", title: "Read the drop tables of this kind of item from meowdb", cell: (r) => (r.grp === "All items" ? "" : html`<button class="btn btn--sm" type="button" data-fill=${r.grp} ?disabled=${!!FILL.get(r.grp)?.busy} title="Read the drop table of every item here that has none yet">${FILL.get(r.grp)?.label || "Get missing"}</button>`), value: () => 0 },
  ];
  const total = { grp: "All items", items: tot, has_type: sum("has_type"), has_level: sum("has_level"), has_job: sum("has_job"), has_game_id: sum("has_game_id"), has_card: sum("has_card"), icons: sum("icons"), meowdb_page: sum("meowdb_page"), history: sum("history"), cozy_price: sum("cozy_price"), meso_price: sum("meso_price"), listings: sum("listings"), sales: sum("sales") };
  paint(tableView({ columns: cols, rows: [total, ...g], sort, empty: "No items yet.", rowKey: (r) => r.grp }), $("#coverage"));
  paint(tableView({ columns: [
    { key: "label", label: "Field", cell: (r) => html`<span class="strong">${r.label}</span>`, value: (r) => r.label },
    { key: "source", label: "Source", cell: (r) => r.source, value: (r) => r.source },
    { key: "missing", label: "Missing", num: true, cell: (r) => fmt(r.missing), value: (r) => r.missing },
    { key: "why", label: "Why", cell: (r) => (r.missing ? html`${r.why}${r.examples.length ? html`<br><span class="muted small">${r.examples.join(", ")}${r.missing > r.examples.length ? ", …" : ""}</span>` : ""}` : "—"), value: (r) => r.why },
  ], rows: DATA.fields, sort: { key: "", dir: 1 }, empty: "No items yet." }), $("#fields"));
}

async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", arrange: ["#page"], defaultNav: "left", defaultShape: "soft", footer: { about: "What the hub holds for every item, from where, and how fresh it is." } });
  // 1. what is missing (click a cell to get exactly that), 2. a custom scan, 3. where the data comes from
  paint(html`${tile("1 · What is missing", html`<div id="gap-msg" class="small muted" role="status"></div><div id="coverage"></div><h3 class="small">Where each field comes from</h3><div id="fields"></div>`, { sub: html`Each cell is the share of that kind of item that has that data. <b>Click a cell that is not 100%</b> to get exactly what is missing there, from the right source: name, type, level, class and icons come from the game files (nothing to fetch), drop tables and long history from meowdb, listings from cozy.markets, prices from meso.watch.` })}
    ${tile("2 · Scan a custom set", html`<div id="scan"></div>`, { sub: "Pick scrolls or equipment by slot, stat, class and level; the buttons show how much of it is already done." })}
    ${tile("3 · Sources", html`<div id="sources"></div>`, { sub: "Latest prices and listings come from cozy.markets and meso.watch; meowdb supplies only drop tables and the long price history." })}
    ${tile("4 · Every dataset", html`<div id="datasets"></div>`, { sub: "Everything the hub serves to the apps. Open one to see its rows (first 100); the ones for one item take its id." })}`, $("#page"));
  const load = startLoad({ label: "Loading coverage" }); load.step("Loading coverage (1 of 1)", 0, 1);
  try { DATA = await hub("/api/coverage", { ttl: 0 }); load.done(); } catch (e) { load.fail(e); $("#status").textContent = "The hub is off: " + e.message; paint(errorBanner({ message: "The hub is off", error: e, onRetry: () => location.reload() }), $("#page")); loading.done(); return; }
  draw(); bindSort($("#coverage"), sort, draw);
  // one cell: the items of that kind missing that field, fetched from the source that has it
  $("#coverage").addEventListener("click", async (e) => {
    const c = /** @type {any} */ (e.target).closest("[data-gap]"); if (!c) return;
    const field = c.dataset.gap, grp = c.dataset.grp, msg = $("#gap-msg"), say = (t) => { msg.textContent = `${grp} · ${field.replace(/^has_/, "").replace(/_/g, " ")}: ${t}`; };
    c.disabled = true;
    try {
      const g = await hub(`/api/gap-ids?grp=${encodeURIComponent(grp)}&field=${field}`, { ttl: 0 });
      if (!g.total) { say("nothing missing."); return; }
      // one job with every id: a second tab opened without a click is popup-blocked, so the ids are never split
      const run = (kind, list, key) => getNewData({ kind, params: { [key]: list } }, { timeoutMs: JOB_WAIT_MS, onProgress: (t) => say(`${t} (${list.length} asked)`) });
      if (["has_level", "has_job", "has_type", "has_game_id"].includes(field)) { say(`${g.total} items have no record in the game files, so there is nothing to fetch.`); return; }
      if (field === "has_card") { if (!g.meowdb_ids.length) { say("these items have no meowdb page yet: open meowdb.com/msclassic/item-db/all with the extension first."); return; } await run("card-scan", g.meowdb_ids, "meowdb_ids"); }
      else if (field === "history") await run("cozy-history", g.ids, "ids");
      else if (field === "listings" || field === "cozy_price" || field === "sales") await run("items-scan", g.ids, "ids");
      else if (field === "meso_price") { if (!g.game_ids.length) { say("no game id: these items are not in the game files."); return; } await run("mesowatch-scan", g.game_ids, "game_ids"); }
      else if (field === "meowdb_page") { say("the meowdb page of an item is found from the meowdb item list: open meowdb.com/msclassic/item-db/all with the extension."); return; }
      DATA = await hub("/api/coverage", { ttl: 0 }); draw(); say("done.");
    } catch (err) { say(err.message); } finally { c.disabled = false; }
  });
  $("#coverage").addEventListener("click", async (e) => {
    const b = /** @type {any} */ (e.target).closest("[data-fill]"); if (!b) return; const grp = b.dataset.fill, st = $("#status");
    const label = (t, busy = true) => { FILL.set(grp, { label: t, busy }); draw(); };
    label("Working…");
    try {
      const plan = await hub("/api/scan-plan?grp=" + encodeURIComponent(grp), { ttl: 0 });
      if (!plan.total) { st.textContent = grp + ": every drop table is saved."; label("Complete", false); return; }
      await getNewData({ kind: "card-scan", params: { meowdb_ids: plan.meowdb_ids } }, { timeoutMs: JOB_WAIT_MS, onProgress: (t) => { st.textContent = grp + ": " + t + " (" + plan.total + " asked)"; label(t.replace(/^.*?(\d+ of \d+).*$/, "$1")); } });
      FILL.delete(grp); DATA = await hub("/api/coverage", { ttl: 0 }); draw(); st.textContent = grp + ": done.";
    } catch (err) { st.textContent = err.message; FILL.delete(grp); draw(); }
  });
  const fixBtn = document.createElement("button"); fixBtn.className = "btn btn--sm"; fixBtn.type = "button"; fixBtn.textContent = "Fix categories from saved cards";
  fixBtn.addEventListener("click", async () => {
    fixBtn.disabled = true; fixBtn.textContent = "Fixing categories…"; $("#status").textContent = "The hub is applying the saved cards…";
    try { const r = await hubPost("/api/fix-categories", {}); DATA = await hub("/api/coverage", { ttl: 0 }); draw(); $("#status").textContent = r.cards + " cards applied; " + r.uncategorised + " items still without a real type."; }
    catch (err) { $("#status").textContent = "Fix categories failed: " + err.message; }
    finally { fixBtn.disabled = false; fixBtn.textContent = "Fix categories from saved cards"; }
  });
  $("#coverage").before(fixBtn);
  mountScanBuilder($("#scan"));
  mountDatasets($("#datasets")); enableCollapse();
  $("#status").textContent = `${fmt(DATA.totals.items)} items`;
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
