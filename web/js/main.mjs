// Data Hub: the physical form of the hub's database. Browse every item by the game's own categories, look at every parameter and source,
// the meowdb card, the market (listings, sales, history), buffs and the reference pages captured from other sites.
// Drawn with lit-html: each view is drawn fresh when it opens (fresh), its tables redraw in place on sort or filter (draw).
import { keepPosition } from "/shared/js/keep-position.mjs";
import { initShell } from "/shared/js/shell.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { fmt, meso, ago, bindSort, nxPer1k } from "/shared/js/bento.mjs";
import { html, nothing, live, draw, fresh, sty } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { listingInfoView } from "/shared/js/listing-info.mjs";
import { getNewData } from "/shared/js/hub.mjs";
import { patchHistory, patchHistoryView } from "./patch-history.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { mountVariantPanel } from "/shared/js/variant-panel.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
const $ = (s, r = document) => r.querySelector(s);
const HUB = "";   // the Wiki is served by the hub itself
const get = async (path) => { const r = await fetch(path, { cache: "no-store" }); if (!r.ok) { const rid = r.headers.get("X-Request-Id") || ""; throw Object.assign(new Error(`${path}: HTTP ${r.status}${rid ? ` (ref ${rid.slice(0, 8)})` : ""}`), { requestId: rid }); } return r.json(); };
const status = (t) => { $("#status").textContent = t; };
const iconSrc = (u) => (/^https?:/.test(u) ? u : HUB + u);   // icons from meowdb or cozy are full links; ours are relative
const icon = (i, cls = "") => (i.icon_url ? html`<img class=${cls} src=${iconSrc(i.icon_url)} alt="" loading="lazy">` : html`<span class=${`noicon ${cls}`} title="No icon yet">?</span>`);
const named = (r, name = r.name) => html`<span class="icon-cell">${icon(r)}<b>${name}</b></span>`;
const pill = (text, on) => html`<span class=${`pill ${on ? "pill--ok" : "pill--off"}`}>${text}</span>`;
const advice = (r) => html`<span class=${`pill ${r.action === "buy" ? "pill--ok" : r.action === "sell" ? "pill--off" : ""}`} title=${`score ${r.score}/100`}>${r.action}</span>`;
const empty = (t) => emptyState({ kind: "none", what: "data", hint: t });
const failed = (e, message, hint, onRetry) => html`${errorBanner({ message, error: e, onRetry })}${empty(hint)}`;

const S = { open: new Set(["Equip"]), top: "Equip", sub: null, q: "", job: "", lvmin: "", lvmax: "", only: "", sort: "name", dir: "asc", offset: 0, limit: 100, rows: [], total: 0, tree: null };

// ---------- items ----------
async function loadTree() { S.tree = await get("/api/hub/tree"); }
async function loadItems(append = false) {
  const q = new URLSearchParams({ top: S.top || "", sub: S.sub || "", q: S.q, job: S.job, lvmin: S.lvmin, lvmax: S.lvmax, only: S.only, sort: S.sort, dir: S.dir, limit: String(S.limit), offset: String(append ? S.offset : 0) });
  const j = await get("/api/hub/items?" + q);
  S.rows = append ? S.rows.concat(j.items) : j.items; S.total = j.total; S.offset = S.rows.length;
}
const ONLY = [["", "All"], ["priced", "With a price"], ["icon", "With an icon"], ["noicon", "Without an icon"], ["card", "With a meowdb card"]];
function renderItems() {
  const host = $("#view-items");
  const tree = S.tree.tops.map((t) => html`<button class=${`cat-top${S.top === t.name && !S.sub ? " is-on" : ""}`} data-top=${t.name} aria-expanded=${String(S.open.has(t.name))}><span class=${`cat-chev${S.open.has(t.name) ? " is-open" : ""}`} aria-hidden="true"></span>${t.name}<span class="cat-count">${fmt(t.count)}</span></button>${S.open.has(t.name) ? t.subs.map((s) => html`<button class=${`cat-sub${S.sub === s.name && S.top === t.name ? " is-on" : ""}`} data-top=${t.name} data-sub=${s.name ?? ""}>${s.name || "(not sorted yet)"}<span class="cat-count">${fmt(s.count)}</span></button>`) : nothing}`);
  fresh(html`<div class="hub-grid">
    ${tile("Categories", html`<div class="cat-tree" id="tree">${tree}</div>`, { sub: `${fmt(S.tree.total)} items` })}
    <div class="detail">
      ${tile(`${S.top || "All"}${S.sub ? " · " + S.sub : ""}`, html`<div class="filters">
        <label class="field"><span class="field__label">Search</span><input id="f-q" type="search" placeholder="name…" .value=${live(S.q)}></label>
        <label class="field"><span class="field__label">Class</span><select id="f-job"><option value="">Any</option><option ?selected=${S.job === "Thief"}>Thief</option><option ?selected=${S.job === "Any"}>Any</option></select></label>
        <label class="field"><span class="field__label">Level from</span><input id="f-lv1" type="number" min="0" max="250" .value=${live(S.lvmin)} placeholder="any"></label>
        <label class="field"><span class="field__label">to</span><input id="f-lv2" type="number" min="0" max="250" .value=${live(S.lvmax)} placeholder="any"></label>
        <label class="field"><span class="field__label">Show</span><select id="f-only">${ONLY.map(([v, l]) => html`<option value=${v} ?selected=${S.only === v}>${l}</option>`)}</select></label>
      </div><div id="items-table"></div><div class="more-row" id="more"></div>`, { sub: html`<span id="items-match">${fmt(S.total)} items match</span>` })}
      <div id="item-detail"></div>
    </div></div>`, host);
  drawTable(); enhanceInputs(host);
  $("#tree").addEventListener("click", async (e) => { const t = /** @type {any} */ (e.target).closest("[data-top]"); if (!t) return; const top = t.dataset.top; if (t.dataset.sub !== undefined) { S.top = top; S.sub = t.dataset.sub || null; } else if (S.top === top && !S.sub) { S.open.has(top) ? S.open.delete(top) : S.open.add(top); renderItems(); return; } else { S.top = top; S.sub = null; S.open.add(top); } await loadItems(); renderItems(); });
  const apply = async () => { S.q = $("#f-q").value; S.job = $("#f-job").value; S.lvmin = $("#f-lv1").value; S.lvmax = $("#f-lv2").value; S.only = $("#f-only").value; await loadItems(); drawTable(); $("#items-match").textContent = `${fmt(S.total)} items match`; };
  let t = null; host.querySelector(".filters").addEventListener("input", () => { clearTimeout(t); t = setTimeout(apply, 250); }); host.querySelector(".filters").addEventListener("change", apply);
  // the table: sorted by the hub (every page of results), not in the page; a row opens the item (click or Enter)
  const box = $("#items-table");
  box.dataset.sortBound = "1";
  box.addEventListener("click", async (e) => {
    const b = /** @type {any} */ (e.target).closest("th .tt-sort");
    if (b) { const k = b.dataset.sort; S.dir = S.sort === k && S.dir === "asc" ? "desc" : "asc"; S.sort = k; await loadItems(); drawTable(); return; }
    const tr = /** @type {any} */ (e.target).closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id));
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = /** @type {any} */ (e.target).closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); } });
  $("#more").addEventListener("click", async (e) => { if (!/** @type {any} */ (e.target).closest("#more-btn")) return; await loadItems(true); drawTable(); });
}
// Which parameters an item can hold, by category and sub-category. A parameter that does not hold is not a column and never counts as missing.
const PARAM_RULES = {
  level: (r) => r.top === "Equip" || /^(Throwing Star|Arrow|Bullet)$/.test(String(r.sub || "")),
  job: (r) => r.top === "Equip",
};
// the scan panel: how many items, and for each parameter the share that has it. An item that does not hold a parameter at all
// (a potion has no level or class) counts as complete for that parameter, so it never drags the share down.
/** @type {[string, string, (r: any) => boolean, (r: any) => boolean][]} */
const PARAMS = [
  ["icon", "Icon", (r) => !!r.icon_url, () => true],
  ["level", "Level", (r) => r.level != null, (r) => PARAM_RULES.level(r)],
  ["job", "Class", (r) => !!r.job, (r) => PARAM_RULES.job(r)],
  ["price", "Usual price", (r) => r.usual != null, () => true],
  ["npc", "NPC price", (r) => r.npc_price != null, () => true],
  ["listings", "Listings", (r) => r.listings != null, () => true],
  ["card", "meowdb card", (r) => !!r.has_card, () => true],
  ["history", "History", (r) => !!r.has_history, () => true],
];
const ITEM_COLS = [
  { key: "name", label: "Item", cell: (r) => named(r) },
  { key: "sub", label: "Type", cell: (r) => [r.group, r.sub].filter(Boolean).join(" · ") || "—" },
  { key: "level", label: "Lv", num: true, cell: (r) => r.level ?? "—" }, { key: "job", label: "Class", cell: (r) => r.job || "—" },
  { key: "game_id", label: "Game id", num: true, cell: (r) => r.game_id ?? "—" },
  { key: "usual", label: "Usual price", num: true, cell: (r) => (r.usual != null ? meso(r.usual) : "—") },
  { key: "npc_price", label: "NPC", num: true, cell: (r) => (r.npc_price != null ? meso(r.npc_price) : "—") },
  { key: "listings", label: "Listed", num: true, cell: (r) => r.listings ?? "—" },
  { key: "last_scanned", label: "Scanned", cell: (r) => (r.last_scanned ? ago(r.last_scanned) : "—") },
  { key: "flags", label: "Data", cell: (r) => html`${r.has_card ? html`<span class="pill pill--ok" title="meowdb card">card</span> ` : nothing}${r.has_history ? html`<span class="pill pill--ok" title="market history">history</span>` : nothing}`, value: (r) => (r.has_card ? 1 : 0) + (r.has_history ? 1 : 0) },
];
function drawTable() {
  const rowsNow = S.rows || [], n = rowsNow.length;
  // counts for the whole (sub)category come from the hub (filled in by fillGapButtons), not from the 100 rows loaded so far
  const chips = PARAMS.map(([key, label]) => html`<span class="scan-chip" data-field=${key}><small>${label}</small><b>…</b><span class="scan-bar"><i ${sty("width:0%")}></i></span><small></small></span>`);
  const panel = n ? html`<div class="scan-panel" role="status"><div class="scan-panel__head"><b>${S.top || "All items"}${S.sub ? " · " + S.sub : ""}</b> <span class="muted small">${fmt(n)} of ${fmt(S.total)} items</span></div><div class="scan-panel__params">${chips}</div>${gapBar({ top: S.top || null, sub: S.sub || null })}</div>` : nothing;
  // columns that do not hold for anything shown (a potion has no level or class) are left out
  const holds = (key) => !PARAMS.find((p) => p[0] === key) || rowsNow.some(PARAMS.find((p) => p[0] === key)[3]);
  const shown = ITEM_COLS.filter((c) => !({ level: "level", job: "job" })[c.key] || holds(c.key));
  const sort = { key: S.sort, dir: S.dir === "asc" ? 1 : -1 };
  draw(html`${panel}${tableView({ columns: shown, rows: S.rows, sort: null, filters: false, empty: "No item matches these filters.", rowKey: (r) => r.id, rowId: (r) => r.id })}`, $("#items-table"));
  // the hub sorted the rows: the header shows that order
  for (const th of $("#items-table").querySelectorAll("th")) { const k = th.querySelector(".tt-sort")?.dataset.sort; if (k === sort.key) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending"); else th.removeAttribute("aria-sort"); }
  if (n) fillGapButtons();
  draw(S.rows.length < S.total ? html`<button class="btn" id="more-btn">Show more (${fmt(S.total - S.rows.length)} left)</button>` : nothing, $("#more"));
}

// ---------- per (sub)category: get icons, prices, price history and parameters for exactly what is on screen ----------
// One bar of buttons for any table. `scope` is { top, sub } for a category, or { ids } / { names } for exactly the rows shown.
function gapBar(scope) {
  return html`<div class="scan-actions cluster" data-gaps data-scope=${JSON.stringify(scope)}>
      <button class="btn btn--sm" type="button" data-gap="icon" title="Pictures from maplestory.io, or meowdb when maplestory.io has none">Get icons</button>
      <button class="btn btn--sm" type="button" data-gap="price" title="Current prices from cozy.markets, through the extension">Get price</button>
      <button class="btn btn--sm" type="button" data-gap="history" title="Price history from meowdb, through the extension">Get price history</button>
      <button class="btn btn--sm" type="button" data-gap="card" title="Description, type, level, class and game id from meowdb item cards">Get parameters</button>
      <span class="small muted" data-gap-msg role="status"></span></div>`;
}
async function fillGapButtons() {
  const label = { icon: "Get icons", price: "Get price", history: "Get price history", card: "Get parameters" };
  for (const bar of document.querySelectorAll("[data-gaps]")) {
    try { /** @type {any} */ (bar)._gaps = await fetch(HUB + "/api/hub/gaps", { method: "POST", headers: { "Content-Type": "application/json" }, body: /** @type {any} */ (bar).dataset.scope }).then((x) => x.json()); } catch { continue; }
    // parameter chips of the same panel: the real count of items that have it, of the items that can have it
    bar.closest(".scan-panel")?.querySelectorAll("[data-field]").forEach((c) => {
      const f = /** @type {any} */ (bar)._gaps.fields?.[/** @type {any} */ (c).dataset.field]; if (!f) return;
      if (!f.total) { /** @type {any} */ (c).hidden = true; return; }
      const pct = Math.round((100 * f.have) / f.total);
      c.querySelector("b").textContent = pct + "%"; c.querySelector("i").style.width = pct + "%";
      c.querySelector("small:last-child").textContent = `${fmt(f.have)} of ${fmt(f.total)}`;
      /** @type {any} */ (c).title = `${fmt(f.have)} of the ${fmt(f.total)} items that can have it`;
    });
    bar.querySelectorAll("[data-gap]").forEach((b) => {
      const g = /** @type {any} */ (bar)._gaps[/** @type {any} */ (b).dataset.gap]; if (!g) return;
      const pct = g.total ? Math.round((100 * g.have) / g.total) : 100;
      b.textContent = `${label[/** @type {any} */ (b).dataset.gap]} · ${fmt(g.have)} of ${fmt(g.total)} (${pct}%)`;
      /** @type {any} */ (b).title = `${fmt(g.have)} of ${fmt(g.total)} items have it${g.ids.length ? `; ${fmt(g.ids.length)} to fetch` : ""}${g.skip ? `; ${fmt(g.skip)} cannot have it (not sold or no source)` : ""}`;
      /** @type {any} */ (b).disabled = !g.ids.length;
      if (g.no_id) /** @type {any} */ (b).title += ` · ${g.no_id} of the missing items have no meowdb id yet`;
    });
  }
}
async function runGap(kind, say, GAPS) {
  const g = GAPS?.[kind]; if (!g?.ids.length) return say("Nothing to fetch here.");
  let summary = "";
  if (kind === "icon") {
    // streamed: one line per item, so the message counts every item as it is done
    const r = await fetch(HUB + "/api/icons/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: g.ids, limit: g.ids.length, stream: true }) });
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "", sum = null;
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue;
        const x = JSON.parse(line);
        if (x.summary) sum = x.summary;
        else say(`Icons: ${fmt(x.done)} of ${fmt(x.of)} (${Math.round((100 * x.done) / x.of)}%) · ${fmt(x.found)} found · last: ${x.name} ${x.source ? "✓ " + x.source : "✗"}`);
      }
    }
    summary = `Icons: ${fmt(sum?.found ?? 0)} of ${fmt(g.ids.length)} found (${fmt(sum?.meowdb ?? 0)} from meowdb); ${fmt(sum?.missed ?? 0)} have no picture under this name yet.`;
  } else {
    // one job with every missing item: the extension paces it and shows "n of N"; splitting it made only the first part run
    const job = { price: ["items-scan", "ids"], history: ["history-scan", "meowdb_ids"], card: ["card-scan", "meowdb_ids"] }[kind];
    const r = await getNewData({ kind: job[0], params: { [job[1]]: g.ids } }, { onProgress: (t) => say(t) });
    const res = r?.result || r || {};
    summary = `Done: ${fmt(res.count ?? 0)} of ${fmt(g.ids.length)} saved${res.failed?.length || res.skipped?.length ? `, ${fmt((res.failed || res.skipped).length)} failed (try again later)` : ""}.`;
  }
  say(summary + " Updating…");
  await fillGapButtons();
  say(summary);
  const v = document.querySelector(".view.is-active")?.id?.replace("view-", "");
  if (v === "items") { await loadItems(); drawTable(); } else if (v) switchView(v);
}
document.addEventListener("click", async (e) => {
  const b = /** @type {any} */ (e.target).closest("[data-gap]"); if (!b) return;
  const bar = b.closest("[data-gaps]"), msg = bar?.querySelector("[data-gap-msg]");
  const say = (t) => { if (msg) msg.textContent = t; };
  b.disabled = true;
  try { await runGap(b.dataset.gap, say, bar?._gaps); } catch (err) { say(err.message); } finally { b.disabled = false; }
});

// ---------- one item, everything the hub knows ----------
const STAT_COLS = [{ key: "stat", label: "Parameter" }, { key: "value", label: "Value" }, { key: "source", label: "Source" }, { key: "status", label: "Status" }, { key: "at", label: "Read", cell: (r) => (r.at ? ago(r.at) : "—") }];
const WHERE_COLS = [{ key: "npc", label: "NPC" }, { key: "map", label: "Map" }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "src", label: "Price from" }, { key: "state", label: "In this release", cell: (r) => (r.state === "open" ? pill("open", true) : pill(r.state, false)) }];
const DROP_COLS = [{ key: "monster", label: "Monster" }, { key: "lv", label: "Lv", num: true }, { key: "map", label: "Best map" }, { key: "share", label: "Seen" }, { key: "state", label: "Source", cell: (r) => (r.state === "seen in Classic" ? pill("Classic", true) : pill(r.state, false)) }];
const LIST_COLS = [{ key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "slots", label: "Slots", num: true, cell: (r) => r.slots ?? "—" }, { key: "stats", label: "Stats", cell: (r) => Object.entries(r.stats).filter(([k]) => k !== "slots").map(([k, v]) => `${k} ${v}`).join(", ") || "—" }, { key: "where", label: "Where", cell: (r) => listingInfoView({ ...r, price: null }, { price: false }), value: (r) => r.channel ?? 0 }];
const SALE_COLS = [{ key: "sold_at", label: "Sold", cell: (r) => ago(r.sold_at), value: (r) => Date.parse(r.sold_at) }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "shop", label: "Seller", cell: (r) => r.shop || "—" }, { key: "shop_title", label: "Shop", cell: (r) => r.shop_title || "—" }, { key: "channel", label: "Where", cell: (r) => (r.channel != null ? "Ch " + r.channel : "—") + (r.room != null ? " · Room " + r.room : "") }];
/** What the game client says about the item (d.record from the hub): icon, requirements, stats with their range, slots, gender. */
function gameView(r) {
  const g = r?.game; if (!g) return nothing;
  const req = g.req || {}, reqText = [req.level ? "level " + req.level : "", ...["str", "dex", "int", "luk", "fame"].filter((k) => req[k]).map((k) => k.toUpperCase() + " " + req[k]), (req.jobs || []).join(" / ")].filter(Boolean).join(" · ");
  const ranges = Object.entries(g.stat_range || {}).map(([stat, x]) => ({ stat, base: x.base, min: x.min, avg: x.avg, max: x.max }));
  const RANGE_COLS = [{ key: "stat", label: "Stat" }, { key: "base", label: "Base", num: true }, { key: "min", label: "Min", num: true }, { key: "avg", label: "Avg", num: true }, { key: "max", label: "Max", num: true }];
  return html`<h3 class="small">From the game client</h3><div class="detail-head">${g.icon ? html`<img src=${g.icon} alt="" width="32" height="32">` : nothing}<dl class="kv">
      <dt>Game id</dt><dd>${g.game_id}${g.kind ? " · " + g.kind : ""}${g.slot ? " · " + g.slot : ""}${g.cash ? " · cash" : ""}</dd>
      <dt>Requires</dt><dd>${reqText || "—"}</dd>
      <dt>Upgrade slots</dt><dd>${g.slots ?? "—"}</dd><dt>Gender</dt><dd>${g.gender ?? "any"}</dd>
      ${g.price != null ? html`<dt>NPC sells for</dt><dd>${meso(g.price)}</dd>` : nothing}
    </dl></div>${g.description ? html`<p class="small">${g.description}</p>` : nothing}
    ${ranges.length ? html`<p class="small muted">Stat range of a clean copy: base ± (floor(base / 10) + 1), never below 0.</p>${tableView({ columns: RANGE_COLS, rows: ranges, filters: false })}` : nothing}`;
}
async function openItem(id) {
  const box = $("#item-detail"); fresh(tile("Loading…", empty("Reading the item…")), box);
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  const d = await get("/api/hub/item/" + id), it = d.item, card = d.card;
  const statRows = Object.entries(d.stats).flatMap(([k, arr]) => arr.map((x) => ({ stat: k, value: x.raw ?? x.value, source: x.source, status: x.status || "", at: x.captured_at })));
  const where = (card?.buy || []).map((b) => ({ npc: b.npc, map: [b.map, b.town].filter(Boolean).join(" · "), price: b.price, state: b.active ? "open" : b.inactive_reason, src: b.price_source }));
  const drops = (card?.drops || []).map((x) => ({ monster: x.monster, lv: x.level, map: x.best_map || "—", share: x.share != null ? Math.round(x.share * 100) + "% (" + x.seen + "/" + x.spawns + ")" : "—", state: x.active ? "seen in Classic" : x.inactive_reason }));
  const last = d.snapshots.at(-1);
  fresh(tile(it.name, html`<div class="detail">
      <div class="detail-head">${icon(it, "")}<dl class="kv">
        <dt>Category</dt><dd>${[it.top, it.group, it.sub].filter(Boolean).join(" › ")}</dd>
        <dt>Ids</dt><dd>hub ${it.id}${it.game_id ? " · game " + it.game_id : ""}${it.meowdb_id ? " · meowdb " + it.meowdb_id : ""}</dd>
        <dt>Level / class</dt><dd>${it.level ?? "—"} / ${it.job ?? "—"}</dd>
        <dt>Prices</dt><dd>usual ${it.usual != null ? meso(it.usual) : "—"} · lowest ${it.lowest != null ? meso(it.lowest) : "—"}${it.npc_price != null ? " · NPC " + meso(it.npc_price) : ""}</dd>
        <dt>Links</dt><dd><a href=${d.links.cozy} target="_blank" rel="noopener">cozy.markets</a>${d.links.meowdb ? html` · <a href=${d.links.meowdb} target="_blank" rel="noopener">meowdb</a>` : nothing}</dd>
      </dl></div>
      <div class="cluster"><button class="btn btn--sm" id="d-icon" type="button" title="Find the game id and the picture on maplestory.io">Find icon</button><button class="btn btn--sm" id="d-data" type="button" title="Open this item on cozy.markets with the Chrome extension and read its prices, listings and history">Get data with the extension</button><span class="small muted" id="d-msg" role="status"></span></div>
      ${gameView(d.record)}
      ${card?.description ? html`<p>${card.description}</p>` : nothing}
      ${card?.stacking ? html`<p class="small muted">Buff slot: ${card.stacking.slot || "—"} · cannot be used together with: ${(card.stacking.same_slot || []).join(", ") || "—"}</p>` : nothing}
      <h3 class="small">Parameters from every source</h3>${statRows.length ? tableView({ columns: STAT_COLS, rows: statRows }) : empty("No parameters read yet for this item.")}
      ${where.length ? html`<h3 class="small">Where to buy</h3>${tableView({ columns: WHERE_COLS, rows: where })}` : nothing}
      ${drops.length ? html`<h3 class="small">Dropped by (player-gathered)</h3><p class="small muted">Drops are not in the game client: these were gathered by players on meowdb.</p>${tableView({ columns: DROP_COLS, rows: drops })}` : nothing}
      <h3 class="small">Market now</h3>${d.listings.length ? html`<p class="small muted">${d.scan ? `${d.scan.listing_count} listings read ${ago(d.scan.captured_at)} (${d.scan.window_label}); the cheapest 25:` : ""}</p>${tableView({ columns: LIST_COLS, rows: d.listings })}` : empty("No listing scan yet for this item.")}
      <h3 class="small">Sales and history</h3>${last ? html`<p class="small">${d.snapshots.length} market snapshots; latest median ${meso(last.median)}, ${fmt(last.day_sold)} sold today, volume ${meso(last.day_volume)}.</p>` : html`<p class="small muted">No history yet: every scan with the extension adds one snapshot.</p>`}
      ${d.sales.length ? tableView({ columns: SALE_COLS, rows: d.sales.slice(0, 40) }) : nothing}
      <div class="d-extras"></div>
      ${it.top === "Equip" ? html`<h3 class="small">Clean variants: buy, scroll, flip</h3><div id="d-variants"></div>` : nothing}
    </div>`, { sub: `${it.top} · ${it.sub || ""}` }), box);
  enhanceInputs(box);
  itemExtras(it).then((t) => { const x = $(".d-extras", box); if (t && x) draw(t, x); });
  if (it.top === "Equip") { const sl = String(it.sub || "").toLowerCase().replace(/s$/, ""); mountVariantPanel($("#d-variants"), { itemId: id, slot: { glove: "gloves", shoe: "shoes", earring: "earring" }[sl] || sl || null }); }
  $("#d-icon")?.addEventListener("click", async () => { $("#d-msg").textContent = "Looking for the icon…"; const r = await fetch(HUB + "/api/icons/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item_id: id }) }).then((x) => x.json()).catch(() => null); $("#d-msg").textContent = r ? (r.found ? "Icon saved." : "maplestory.io has no item with exactly this name.") : "The hub did not answer."; if (r?.found) openItem(id); });
  $("#d-data")?.addEventListener("click", async () => { $("#d-msg").textContent = "The extension opens the page and reads it…"; try { await getNewData({ kind: "items-scan", params: { ids: [id] } }, { onProgress: (t) => { $("#d-msg").textContent = t; } }); openItem(id); } catch (e) { $("#d-msg").textContent = e.message; } });
}

// What the market pages know of one item: Cash Shop insight (worn, sold ever, NX rate, forecast, advice), or the scrolls seen used on it.
let _ci = null, _su = null;
async function itemExtras(it) {
  const [mgr, mhr] = await Promise.all([get("/api/megaphone?name=" + encodeURIComponent(it.name)).catch(() => null), get("/api/megaphone/history?days=14&item_id=" + encodeURIComponent(it.id)).catch(() => null)]);
  const mg = mgr?.item, days = mhr?.history || [];
  // its own list next to the free market: what players ask and offer in megaphones (kerning.gg), per day
  const mh = mg ? html`<h3 class="small">Megaphone market (kerning.gg)</h3><p class="small">7-day median: selling ${mg.sell_median ? meso(mg.sell_median) : "—"} (${mg.sell_players} players), buying ${mg.buy_median ? meso(mg.buy_median) : "—"} (${mg.buy_players} players); shouted by ${fmt(mg.shouted_by)} players. Read ${ago(mg.captured_at)}.</p>
    ${days.length > 1 ? html`<table class="small"><thead><tr><th>Day</th><th>Selling</th><th>Buying</th></tr></thead><tbody>${days.slice(0, 7).map((d) => html`<tr><td>${d.day}</td><td>${d.sell_median ? meso(d.sell_median) : "—"}</td><td>${d.buy_median ? meso(d.buy_median) : "—"}</td></tr>`)}</tbody></table>` : nothing}` : nothing;
  const ph = await patchHistory({ kind: "item", id: it.id }).catch(() => null);
  return html`${mh}${await itemExtras2(it)}${patchHistoryView(ph)}`;
}
async function itemExtras2(it) {
  const k = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (it.top === "Cash" || it.category === "Cash") {
    _ci ||= await get("/api/cash-insights").catch(() => null);
    const r = _ci?.items.find((x) => x.cozy_id === it.id || k(x.name) === k(it.name)); if (!r) return nothing;
    const v = (x) => (x == null ? "—" : fmt(x));
    return html`<h3 class="small">Cash Shop insight</h3><dl class="kv"><dt>Worn</dt><dd>${v(r.worn)} all time · ${v(r.worn_7d)} in 7 days${r.worn_rank ? " · rank " + r.worn_rank : ""}</dd>
      <dt>Sold ever</dt><dd>${v(r.sold_total)} (meso.watch ${v(r.sold_sources.meso_watch)}, cozy ${v(r.sold_sources.cozy)}) · listed ever ${v(r.listed_now)}</dd>
      <dt>Volume</dt><dd>${r.volume ? meso(r.volume) : "—"}</dd>
      ${r.nx_rate ? html`<dt>NX rate</dt><dd>${nxPer1k(r.nx_rate)} (${r.nx_deal || ""}; the market is ${nxPer1k(_ci.nx_rate)})</dd>` : nothing}
      <dt>In 30 days</dt><dd>${r.predict_30d ? meso(r.predict_30d) + ` (${r.predict_pct > 0 ? "+" : ""}${r.predict_pct}%)` : "—"}</dd>
      <dt>Advice</dt><dd>${advice(r)} score ${r.score}/100${r.held ? ` · you hold ${r.held.qty}` : ""}</dd></dl>`;
  }
  _su ||= await get("/api/scroll-usage").catch(() => null);
  const u = _su?.items.find((x) => x.item_id === it.id); if (!u) return nothing;
  const sc = Object.entries(u.scrolls).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ×${c}`).join(", ");
  return html`<h3 class="small">Scrolls seen used</h3><p class="small">${u.sales} sold copies: ${u.avg_used} of ${u.base_slots} slots used on average, ${Math.round(u.clean_share * 100)}% clean.${sc ? " Likely scrolls: " + sc + "." : ""}</p>`;
}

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
async function renderBuffs() {
  const { buffs } = await get("/api/buffs");
  // a buff nobody can buy or loot (GM and inkwell buffs, Cider with no known source) has no market price: it never counts as missing one
  const sold = (b) => !/\b(GM|inkwell)\b/i.test(b.name) && (b.buy.length > 0 || b.drops.length > 0 || b.price != null);
  fresh(tile("Buffs", html`${scanPanel("Buffs", buffs, buffs.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null, sold], ["Duration", (r) => r.duration_min != null]], { names: buffs.map((b) => b.name), no_price: buffs.filter((b) => !sold(b)).map((b) => b.name) })}${tableView({ columns: BUFF_COLS, rows: buffs })}`, { sub: "Inactive shops (not open in this release, COT2) and drops (MSEA, not seen in Classic) are kept and marked, ready for when they open." }), $("#view-buffs"));
}

// ---------- cash shop: crate runs with release dates, prices and every item with its rate ----------
async function renderCrates() {
  const host = $("#view-crates");
  let idx; try { idx = await get("/api/crate-index"); } catch (e) { fresh(tile("Cash shop", failed(e, "Could not read the cash shop", "Open the nexon.com/maplestory sale and rates pages with the Chrome extension to fill it.", renderCrates)), host); return; }
  const day = (d) => { if (!d) return "—"; const x = new Date(d.replace("~", "")); return `${x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} '${String(x.getUTCFullYear()).slice(2)}`; };
  const sc = { key: "start", dir: 1 }, si = { key: "released", dir: 1 };
  const ccols = [
    { key: "crate", label: "Crate", cell: (r) => (r.url ? html`<a href=${r.url} target="_blank" rel="noopener" title="The official sale page on nexon.com">${r.crate}</a>` : r.crate) }, { key: "rates", label: "Rates", cell: (r) => (r.rates_url ? html`<a href=${r.rates_url} target="_blank" rel="noopener">post</a>` : "—"), value: (r) => (r.rates_url ? 1 : 0) }, { key: "period", label: "Period", num: true, cell: (r) => r.period ?? "—" }, { key: "start", label: "Released", cell: (r) => day(r.start), value: (r) => r.start || "" }, { key: "end", label: "Ended", cell: (r) => day(r.end), value: (r) => r.end || "" },
    { key: "price", label: "Price (1)", num: true, cell: (r) => (r.prices?.[0] ? fmt(r.prices[0].amount) + " NX" : "—"), value: (r) => r.prices?.[0]?.amount ?? 0 },
    { key: "n", label: "Items", num: true, cell: (r) => r.items.length, value: (r) => r.items.length },
    { key: "rated", label: "With a rate", num: true, cell: (r) => r.items.filter((i) => i.rate != null).length, value: (r) => r.items.filter((i) => i.rate != null).length }];
  const icols = [{ key: "name", label: "Item" }, { key: "released", label: "Released", cell: (r) => day(r.released), value: (r) => r.released || "" }, { key: "rate", label: "Rate", num: true, cell: (r) => (r.rate != null ? +(r.rate * 100).toFixed(2) + "%" : "—"), value: (r) => r.rate ?? -1 }, { key: "crates", label: "Crates", cell: (r) => r.crates.join(", ") }];
  fresh(html`${tile("Crates", html`<div id="cr-table"></div>`, { sub: "From nexon.com: each crate ran for two weeks (7 days to open afterwards). Items stay in the game for good and can be sold when unworn." })}
    ${tile("Items", html`<div id="ci-table"></div>`, { sub: `${idx.items.length} items from ${idx.crates.length} crate runs.` })}`, host);
  const panel = scanPanel("Cash shop items", idx.items, idx.items.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null || r.usual != null], ["Level", (r) => r.level != null, (r) => r.level != null]], { names: idx.items.map((i) => i.name) });
  const drawC = () => draw(tableView({ columns: ccols, rows: idx.crates, sort: sc }), $("#cr-table"));
  const drawI = () => draw(html`${panel}${tableView({ columns: icols, rows: idx.items, sort: si })}`, $("#ci-table"));
  drawC(); drawI(); bindSort($("#cr-table"), sc, drawC); bindSort($("#ci-table"), si, drawI);
}

// Market: the whole market per item type, every Cash Shop item with what the hub knows of it (worn, sold, volume, NX rate, forecast),
// what one crate is worth, and which scrolls the sold equips show were used.
async function renderMarket() {
  const host = $("#view-market"); fresh(tile("Market", empty("Reading the hub…")), host);
  const [t, ci, su] = await Promise.all([get("/api/market-by-type"), get("/api/cash-insights"), get("/api/scroll-usage")].map((p) => p.catch(() => null)));
  const pctc = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v}%`);
  fresh(html`${tile("By item type", html`<div id="mk-types"></div>`, { sub: "Every listing and sale cozy.markets has seen, per type. Volume = sold × usual price; sell-through = sold ÷ listed." })}
    ${ci ? tile("Crates", html`<div id="mk-crates"></div>`, { sub: `What one crate is worth on average (drop rate × price now) against its NX price at ${nxPer1k(ci.nx_rate)}, the median of the items sold for NX.` }) : nothing}
    ${ci ? tile("Cash Shop items", html`<div id="mk-cash"></div>`, { sub: `Worn = characters wearing it (ClassicRank; a worn copy can never be traded). Sold ever = the highest of cozy.markets and meso.watch. Forecast = 30 days, its own trend pulled half way to the Cash Shop average (${pctc(Math.round(ci.avg_growth_d * 1000) / 10)} a day). Advice compares it with the average item.` }) : nothing}
    ${su ? tile("Scrolls used on sold equips", html`<div id="mk-scrolls"></div>`, { sub: `From ${fmt(su.sales_read)} sales with stats: slots used, and the stat the base item never has split into the most likely scroll tiers.` }) : nothing}`, host);
  const st = { key: "volume", dir: -1 }, sc = { key: "ev_ratio", dir: -1 }, si = { key: "score", dir: -1 }, ss = { key: "used", dir: -1 };
  const typeCols = [{ key: "type", label: "Type" }, { key: "items", label: "Items", num: true }, { key: "listed", label: "Listed ever", num: true, cell: (r) => fmt(r.listed) }, { key: "sold", label: "Sold ever", num: true, cell: (r) => fmt(r.sold) }, { key: "sell_through", label: "Sell-through", num: true, cell: (r) => (r.sell_through == null ? "—" : r.sell_through + "%") }, { key: "volume", label: "Volume", num: true, cell: (r) => meso(r.volume) }, { key: "volume_share", label: "Share", num: true, cell: (r) => r.volume_share + "%" }];
  const crateCols = [{ key: "name", label: "Crate", cell: (r) => r.name + (r.label ? ` (${r.label})` : "") }, { key: "price_nx", label: "NX", num: true, cell: (r) => fmt(r.price_nx) }, { key: "ev_meso", label: "Worth of one", num: true, cell: (r) => meso(r.ev_meso) }, { key: "cost_meso", label: "NX in meso", num: true, cell: (r) => (r.cost_meso ? meso(r.cost_meso) : "—") }, { key: "ev_ratio", label: "Worth ÷ cost", num: true, cell: (r) => (r.ev_ratio == null ? "—" : html`<span class=${r.ev_ratio >= 1 ? "up" : "down"}>${r.ev_ratio}×</span>`) }];
  const cashCols = [{ key: "name", label: "Item", cell: (r) => html`${r.name}${r.held ? html` <span class="pill pill--ok" title="In your NX Portfolio">×${r.held.qty}</span>` : nothing}` }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "worn", label: "Worn", num: true, cell: (r) => fmt(r.worn ?? "—") }, { key: "worn_7d", label: "Worn 7d", num: true, cell: (r) => fmt(r.worn_7d ?? "—") }, { key: "sold_total", label: "Sold ever", num: true, cell: (r) => fmt(r.sold_total ?? "—") }, { key: "listed_now", label: "Listed ever", num: true, cell: (r) => fmt(r.listed_now ?? "—") }, { key: "volume", label: "Volume", num: true, cell: (r) => (r.volume ? meso(r.volume) : "—") }, { key: "nx_rate", label: "🪙 per 1K NX", num: true, value: (r) => r.nx_rate || null, cell: (r) => (r.nx_rate ? html`${nxPer1k(r.nx_rate)}${r.nx_deal && r.nx_deal !== "fair" ? html` <span class="small">${r.nx_deal}</span>` : nothing}` : "—") }, { key: "predict_pct", label: "30 days", num: true, cell: (r) => pctc(r.predict_pct) }, { key: "score", label: "Advice", num: true, cell: (r) => advice(r) }];
  const scrollCols = [{ key: "scroll", label: "Scroll" }, { key: "used", label: "Seen used", num: true }, { key: "on_items", label: "On items", num: true }];
  const dT = () => draw(tableView({ sort: st, rows: t?.types || [], columns: typeCols }), $("#mk-types"));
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
function scanPanel(title, rows, total, fields, missing = "") {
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
async function renderCrafting() {
  const host = $("#view-crafting");
  let d; try { d = await get("/api/crafting"); } catch (e) { fresh(tile("Crafting", failed(e, "Could not read the recipes", "Open meowdb.com/msclassic/crafting with every discipline expanded to fill it.", renderCrafting)), host); return; }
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
async function renderShops() {
  const host = $("#view-shops");
  let d; try { d = await get("/api/npc-shops"); } catch (e) { fresh(tile("NPC shops", failed(e, "Could not read the shops", "Open meowdb.com/msclassic/npc-shops with the extension to fill it.", renderShops)), host); return; }
  // the icon of each item: from the hub's item list by name (shop lines carry only the name)
  const iconByName = {}; try { for (const it of (await get("/api/items?limit=20000&all=1&fields=name,icon_url")).items || []) if (it.icon_url && !iconByName[it.name.toLowerCase()]) iconByName[it.name.toLowerCase()] = it.icon_url; } catch { /* icons are optional */ }
  const rows = d.shops.flatMap((s) => s.items.map((it) => ({ item: it.name, icon_url: iconByName[String(it.name).toLowerCase()] || null, price: it.price, rank: it.rank || "—", shop: s.title, town: s.town, map: s.map, open: s.active })));
  const st = { key: "item", dir: 1 };
  const cols = [{ key: "item", label: "Item", cell: (r) => named(r, r.item) }, { key: "price", label: "Price", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") }, { key: "rank", label: "Needs" }, { key: "shop", label: "Shop" }, { key: "town", label: "Town" }, { key: "map", label: "Map" }];
  // two filters: citizenship shops (the item needs a citizenship grade) or regular ones, and the town (the area)
  let kind = "all", area = "all";
  const towns = [...new Set(rows.map((r) => r.town).filter(Boolean))].sort();
  const KINDS = [["all", "All"], ["citizen", "Citizenship"], ["regular", "Regular"]];
  const drawT = () => {
    const shown = rows.filter((r) => (kind === "all" || (kind === "citizen" ? r.rank !== "—" : r.rank === "—")) && (area === "all" || r.town === area));
    draw(html`${KINDS.map(([k, l]) => html`<button type="button" class=${`seg__btn${k === kind ? " is-active" : ""}`} data-kind=${k} aria-pressed=${String(k === kind)}>${l}</button>`)}`, $("#sh-kinds"));
    draw(html`${scanPanel(kind === "all" ? "All shops" : kind === "citizen" ? "Citizenship shops" : "Regular shops", shown, rows.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null], ["Needs (citizenship)", (r) => r.rank !== "—", () => kind === "citizen"]], { names: [...new Set(shown.map((r) => r.item))] })}${tableView({ columns: cols, rows: shown, sort: st })}`, $("#sh-table"));
    $("#sh-count").textContent = `${shown.length} items shown`;
  };
  fresh(tile("NPC shops", html`<div class="filters" id="sh-filters"><span class="seg" role="group" aria-label="Kind of shop" id="sh-kinds"></span><label class="field"><span class="field__label">Area (town)</span><select id="sh-area"><option value="all">All areas</option>${towns.map((t) => html`<option value=${t}>${t}</option>`)}</select></label><span id="sh-count" class="small muted"></span></div><div id="sh-table"></div>`, { sub: `${rows.length} items in ${d.shops.length} shops. “Needs” is the citizenship grade (in the shop's own town).` }), host);
  $("#sh-filters").addEventListener("click", (e) => { const b = /** @type {any} */ (e.target).closest("[data-kind]"); if (!b) return; kind = b.dataset.kind; drawT(); });
  $("#sh-area").addEventListener("change", (e) => { area = /** @type {any} */ (e.target).value; drawT(); });
  drawT(); bindSort($("#sh-table"), st, drawT);
}

// ---------- reference pages ----------
const REF_COLS = [{ key: "title", label: "Page", cell: (r) => html`<a href="#" data-ref=${`${r.site}/${r.slug}`}>${r.title || r.slug}</a>` }, { key: "site", label: "Site" }, { key: "chars", label: "Text", num: true, cell: (r) => fmt(r.chars) + " chars" }, { key: "sources", label: "Scripts / styles", num: true }, { key: "captured_at", label: "Captured", cell: (r) => ago(r.captured_at) }];
async function renderReference() {
  const { pages } = await get("/api/reference");
  const host = $("#view-reference");
  fresh(html`${tile("Reference pages", tableView({ columns: REF_COLS, rows: pages }), { sub: "Pages captured from other sites with the Chrome extension: readable text, headings, and every script and stylesheet." })}<div id="ref-view"></div>`, host);
  if (host.dataset.bound) return; host.dataset.bound = "1";   // the view is drawn again each time it opens: one listener
  host.addEventListener("click", async (e) => { const a = /** @type {any} */ (e.target).closest("[data-ref]"); if (!a) return; e.preventDefault(); const [site, slug] = a.dataset.ref.split("/"); const j = await get(`/api/reference/${site}/${slug}`); draw(tile(j.title || slug, html`<p class="small"><a href=${j.url} target="_blank" rel="noopener">${j.url}</a> · captured ${ago(j.captured_at)} · ${j.sources.length} scripts / styles saved in <code>${j.capture_dir}</code></p><pre class="ref-text">${j.text}</pre>`), $("#ref-view")); $("#ref-view").scrollIntoView({ behavior: "smooth" }); });
}

// ---------- data health ----------
const HEALTH_COLS = [{ key: "name", label: "Category" }, { key: "count", label: "Items", num: true }, { key: "fix", label: "Fix", cell: (r) => html`<button class="btn btn--sm" data-fix-icons=${r.name} type="button">Icons</button> <button class="btn btn--sm" data-fix-prices=${r.name} type="button">Prices</button>` }];
// Items that are in the game files but cannot be got: the apps hide them, the database and this Wiki keep them. You can overrule the rule per item.
const UN = { category: "", sub: "", q: "", only: "" };
async function renderUnavailable() {
  const host = $("#view-unavailable");
  const qs = new URLSearchParams({ limit: "2000" }); for (const [k, v] of Object.entries(UN)) if (v) qs.set(k, v);
  let d; try { d = await get("/api/unavailable?" + qs); } catch (e) { fresh(empty("The hub did not answer: " + e.message), host); return; }
  const cats = [...new Set(d.summary.map((x) => x.category))], total = d.summary.reduce((a, x) => a + x.count, 0), hidden = d.summary.reduce((a, x) => a + x.hidden, 0);
  const subs = d.summary.filter((x) => x.category === UN.category && x.sub);
  const chip = (label, on, kind, v) => html`<button type="button" class="chip-toggle btn--sm" aria-pressed=${String(on)} data-un-kind=${kind} data-un-v=${v}>${label}</button>`;
  const cols = [
    { key: "icon", label: "", value: () => "", cell: (r) => icon(r, "ico") },
    { key: "name", label: "Item" }, { key: "top", label: "Category", value: (r) => r.top }, { key: "sub", label: "Sub-category", value: (r) => r.sub || "" },
    { key: "level", label: "Level", num: true }, { key: "reason", label: "Why it is listed here" },
    { key: "hidden", label: "In the apps", value: (r) => (r.hidden ? "hidden" : "shown"), cell: (r) => (r.hidden ? "hidden" : "shown (unverified)") },
    { key: "act", label: "", value: () => "", cell: (r) => html`<button type="button" class="btn btn--sm btn--ghost" data-un-avail=${r.id} title="Show it in the apps again">It is available</button>` },
  ];
  draw(tile("Unavailable items", html`
    <p class="small muted">${fmt(total)} items are in the game files but nothing on record says they can be got: no market data, no drop, shop, recipe or crate, and they are not cash shop items. ${fmt(hidden)} are hidden in the apps (unavailable equipment, GM and test items); the rest only show here. The rule can be wrong: press "It is available" and the item comes back.</p>
    <div class="pool-filters__row">${chip("All categories", !UN.category, "cat", "")}${cats.map((c) => chip(`${c} (${fmt(d.summary.filter((x) => x.category === c).reduce((a, x) => a + x.count, 0))})`, UN.category === c, "cat", c))}</div>
    ${subs.length ? html`<div class="pool-filters__row"><span class="field__label">Sub-category</span>${chip("All", !UN.sub, "sub", "")}${subs.map((x) => chip(`${x.sub} (${x.count})`, UN.sub === x.sub, "sub", x.sub))}</div>` : nothing}
    <div class="pool-filters__row">${chip("Hidden in the apps", UN.only === "hidden", "only", "hidden")}${chip("Only shown here", UN.only === "unverified", "only", "unverified")}<input type="search" class="input" data-un-q placeholder="Find by name" aria-label="Find an unavailable item" .value=${live(UN.q)} ${sty("inline-size:16rem")}></div>
    ${tableView({ columns: cols, rows: d.items, sort: null, filters: false, rowKey: (r) => r.id, empty: "Nothing matches." })}`, { sub: `${fmt(d.total)} shown` }), host);
}
document.addEventListener("click", async (e) => {
  const t = /** @type {any} */ (e.target), b = t.closest("[data-un-kind],[data-un-avail]"); if (!b) return;
  if (b.dataset.unAvail) { b.disabled = true; try { const r = await fetch("/api/availability", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: Number(b.dataset.unAvail), available: true }) }); if (!r.ok) throw new Error("HTTP " + r.status); } catch (err) { b.textContent = "Failed: " + err.message; b.disabled = false; return; } }
  else if (b.dataset.unKind === "cat") { UN.category = b.dataset.unV; UN.sub = ""; }
  else if (b.dataset.unKind === "sub") UN.sub = b.dataset.unV;
  else if (b.dataset.unKind === "only") UN.only = UN.only === b.dataset.unV ? "" : b.dataset.unV;
  await keepPosition(document.body, () => renderUnavailable(), { key: b.dataset.unAvail });
});
document.addEventListener("input", (e) => { const t = /** @type {any} */ (e.target); if (t.matches?.("[data-un-q]")) { clearTimeout(/** @type {any} */ (window).__unT); /** @type {any} */ (window).__unT = setTimeout(() => { UN.q = t.value; renderUnavailable(); }, 250); } });

// Backup: one file with a manifest (schema version, row counts, sha256) made from a consistent snapshot; secrets are left out. Verify re-checks the last file.
const BK = { status: null, msg: "", busy: false };
const bytes = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
async function drawBackup(host) {
  let box = host.querySelector("#h-backup");
  if (!box) { box = document.createElement("div"); box.id = "h-backup"; host.append(box); }
  try { BK.status = await get("/api/export/status"); } catch { BK.status = null; BK.msg = "The hub did not answer."; }
  const paint = () => {
    const l = BK.status?.last, v = BK.status?.verify;
    draw(tile("Backup", html`
      <p class="small muted">One file with the hub's own data: a consistent snapshot, a manifest (schema version, row counts, SHA-256) and no tokens or secrets. Made on this PC only.</p>
      <div class="kpis kpis--block">
        <div class="kpi"><b>${l ? ago(l.created_at) : "never"}</b><small>last backup</small></div>
        <div class="kpi"><b>${l ? bytes(l.size) : "—"}</b><small>size</small></div>
        <div class="kpi"><b>${l ? fmt(l.row_total) : "—"}</b><small>rows</small></div>
        <div class="kpi"><b>${v ? (v.ok ? "passed" : "FAILED") : "not checked"}</b><small>${v ? "verified " + ago(v.at) : "verify result"}</small></div>
      </div>
      <div class="cluster"><a class="btn btn--primary btn--sm" id="bk-dl" href="/api/export" download>Download backup</a><button class="btn btn--sm" id="bk-verify" type="button" ?disabled=${!l || BK.busy}>Verify last backup</button><span class="small muted" id="bk-msg" role="status">${BK.msg}</span></div>`, { sub: l ? l.file : "Press Download to make the first one." }), box);
    box.querySelector("#bk-dl")?.addEventListener("click", () => { BK.msg = "Making the backup… the download starts when it is ready."; setTimeout(() => drawBackup(host), 6000); paint(); });
    box.querySelector("#bk-verify")?.addEventListener("click", async () => {
      BK.busy = true; BK.msg = "Checking hash, integrity and row counts…"; paint();
      try { const r = await fetch("/api/export/verify", { method: "POST" }).then((x) => x.json()); BK.msg = r.ok ? `Verified in ${r.ms} ms: hash, integrity and counts match.` : "Verify failed: " + (r.error || Object.entries(r.checks || {}).filter(([, ok]) => !ok).map(([k]) => k).join(", ")); }
      catch (e) { BK.msg = "Verify failed: " + e.message; }
      BK.busy = false; await drawBackup(host);
    });
  };
  paint();
}

async function renderHealth() {
  const host = $("#view-health");
  const counts = await Promise.all(["", "priced", "icon", "noicon", "card"].map((o) => get("/api/hub/items?limit=1&only=" + o)));
  const [n, priced, icons, noicons, cards] = counts.map((x) => x.total);
  const tree = await get("/api/hub/tree");
  const rows = tree.tops.map((t) => ({ name: t.name, count: t.count }));
  fresh(tile("Data health", html`<div class="kpis kpis--block">${[[n, "items"], [priced, "with a price"], [icons, "with an icon"], [noicons, "without an icon"], [cards, "with a meowdb card"]].map(([v, l]) => html`<div class="kpi"><b>${fmt(v)}</b><small>${l}</small></div>`)}</div>
    <div class="cluster"><button class="btn btn--primary btn--sm" id="h-icons" type="button">Fetch missing icons now (maplestory.io)</button><button class="btn btn--sm" id="h-ing" type="button" title="The extension reads the market price of every crafting ingredient on cozy.markets, so the Sin Builder can tell craft from buy">Get crafting ingredient prices</button><button class="btn btn--sm" id="h-ext" type="button" title="The Chrome extension opens the items without a price on cozy.markets and reads them">Get missing prices with the extension</button><span class="small muted" id="h-msg" role="status"></span></div>
    <h3 class="small">Per category</h3>${tableView({ columns: HEALTH_COLS, rows })}`, { sub: "What the Wiki holds and what is still missing, with a button to fix each part." }), host);
  drawBackup(host);
  const msg = (t) => { $("#h-msg").textContent = t; };
  const loopIcons = async () => { for (let i = 0; i < 40; i++) { const r = await fetch(HUB + "/api/icons/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit: 300 }) }).then((x) => x.json()); msg(`Icons: ${fmt(r.total - r.left)} of ${fmt(r.total)} items have one (${Math.round(100 * (r.total - r.left) / r.total)}%). This round: ${fmt(r.found)} found (${fmt(r.meowdb)} from meowdb), ${fmt(r.missed)} with no match by name on maplestory.io.`); if (!r.tried) break; } };
  const scan = async (top) => { const j = await get(`/api/hub/items?top=${encodeURIComponent(top || "")}&limit=60&only=noprice`); const ids = j.items.map((x) => x.id); if (!ids.length) return msg("Nothing to fetch there."); msg(`The extension reads ${ids.length} items…`); try { await getNewData({ kind: "items-scan", params: { ids } }, { onProgress: msg }); msg("Done: the prices are in the hub."); } catch (e) { msg(e.message); } };
  $("#h-icons").addEventListener("click", async () => { msg("Fetching icons…"); await loopIcons().catch((e) => msg(e.message)); renderHealth(); });
  $("#h-ext").addEventListener("click", () => scan(""));
  $("#h-ing").addEventListener("click", async () => { const d = await get("/api/crafting/ingredients"), ids = d.ingredients.filter((x) => x.id && x.usual == null).map((x) => x.id); if (!ids.length) return msg(`${d.priced} of ${d.total} ingredients have a price already.`); msg(`The extension reads ${ids.length} ingredients…`); try { await getNewData({ kind: "items-scan", params: { ids } }, { onProgress: msg }); msg("Done: the ingredient prices are in the hub."); } catch (e) { msg(e.message); } });
  if (host.dataset.bound) return; host.dataset.bound = "1";   // the view is drawn again each time it opens: one listener
  host.addEventListener("click", async (e) => { const i = /** @type {any} */ (e.target).closest("[data-fix-icons]"), p = /** @type {any} */ (e.target).closest("[data-fix-prices]"); if (i) { msg("Fetching icons…"); await loopIcons().catch((x) => msg(x.message)); } else if (p) scan(p.dataset.fixPrices); });
}

// ---------- plumbing ----------
function switchView(v) {
  drawWikiNav(document.querySelector(".hub-tabs"), v, switchView);
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("is-active", s.id === "view-" + v));
  if (v === "skills") renderSkills(); else if (v === "buffs") renderBuffs(); else if (v === "crates") renderCrates(); else if (v === "market") renderMarket(); else if (v === "crafting") renderCrafting(); else if (v === "shops") renderShops(); else if (v === "reference") renderReference(); else if (v === "health") renderHealth(); else if (v === "unavailable") renderUnavailable();
  try { history.replaceState(null, "", "#" + v); } catch { /* ignore */ }
}
// "Get missing data" on a scan panel: fetches what that panel is missing, or says where it comes from.
document.addEventListener("click", async (e) => {
  const b = /** @type {any} */ (e.target).closest("[data-missing]"); if (!b) return;
  const kind = b.dataset.missing, head = b.closest(".scan-panel__head");
  const say = (t) => { const x = head?.querySelector(".muted"); if (x) x.textContent = t; };
  b.disabled = true;
  try {
    if (kind === "items" || kind === "ingredients") {
      const ids = kind === "items"
        ? (await get("/api/hub/items?limit=60&only=noprice")).items.map((x) => x.id)
        : (await get("/api/crafting/ingredients")).ingredients.filter((x) => x.id && x.usual == null).map((x) => x.id);
      if (!ids.length) say("Nothing missing: everything has a price.");
      else { say(`The extension reads ${ids.length} items…`); await getNewData({ kind: "items-scan", params: { ids } }, { onProgress: say }); say("Done: the prices are in the hub. Reload to see them."); }
    } else if (kind === "skills") {
      say("Skills come from meowdb: open the meowdb skills page in Chrome with the extension and press Capture.");
    } else {
      say("These come from the Data page's scans: open Data and use its scan buttons.");
    }
  } catch (err) { say(err.message); } finally { b.disabled = false; }
});

async function main() {
  await initShell({ appId: "wiki", liveInputs: true, defaultNav: "left", defaultShape: "soft", footer: { about: "Everything the MSClassic hub holds, read-only. Your data stays on your computer.", sources: [{ name: "cozy.markets", url: "https://cozy.markets/", used: "Items, prices, listings, sales" }, { name: "meowdb", url: "https://meowdb.com/msclassic", used: "Item cards, formulas, guides, player-gathered drops" }, { name: "MapleStory Classic client (Nexon, originally Wizet)", url: "/hub/game.html#credit", used: "MapleStory and all its art, sprites, icons and game data are by Nexon (originally Wizet). Extracted from the MapleStory Classic client at C:/Nexon/Library/maplestorycw with our own extractor (msclassic/apps/hub/tools/wz: PKG1 .wz reader and encrypted .ms packs, ms-file.mjs ported from WzComparerR2, MIT), by or1n. Used non-commercially; all rights Nexon." }] } });
  drawWikiNav(document.querySelector(".hub-tabs"), "items", switchView);
  status("Loading…");
  // the first screen needs only the category tree and the first page of items; everything else loads when its tab opens
  const load = startLoad({ label: "Loading the wiki" });
  try {
    let n = 0; const tick = (what) => (v) => { n++; load.step(`Loading ${what} (${n} of 2)`, n, 2); return v; };
    load.step("Loading categories (0 of 2)", 0, 2);
    await Promise.all([loadTree().then(tick("categories")), loadItems().then(tick("items"))]);
    renderItems(); load.done(); status(`${fmt(S.tree.total)} items in the hub.`);
  } catch (e) { load.fail(e); status("The hub is off or too old: " + e.message); }
  const h = (location.hash || "").slice(1); if (["buffs", "crates", "crafting", "shops", "reference", "health", "skills", "unavailable"].includes(h)) switchView(h);
}
main().catch((e) => { console.error(e); status("Error: " + e.message); });

// ---------- the full skill catalog (every skill of the Classic world, from meowdb) ----------
const SKILL_COLS = [
  { key: "name", label: "Skill", cell: (r) => named(r) },
  { key: "job", label: "Job", cell: (r) => r.job || "—" },
  { key: "rank", label: "Rank", cell: (r) => r.rank || "—" },
  { key: "max_level", label: "Max lv", num: true, cell: (r) => r.max_level ?? "—" },
  { key: "cooldown", label: "Cooldown", cell: (r) => r.cooldown || "—" },
  { key: "duration", label: "Duration", cell: (r) => r.duration || "—" },
  { key: "description", label: "What it does", cell: (r) => r.description || "—" },
];
async function renderSkills() {
  const host = $("#view-skills");
  let d; try { d = await get("/api/skills"); } catch { fresh(tile("Skills", empty("The skill catalog is not in the hub yet.")), host); return; }
  const skills = d.skills || [];
  if (!skills.length) { fresh(tile("Skills", empty("No skills saved yet.")), host); return; }
  const jobs = ["", ...new Set(skills.map((s) => s.job).filter(Boolean))];
  const st = { key: "job", dir: 1 };
  let job = "", q = "", buffsOnly = false;
  const isBuff = (r) => /(booster|haste|sight|blessing|meditation|rage|boost|shout|magic guard|mastery|potion)/i.test(r.name) || !!r.duration || /for \d+ (sec|min)/i.test(r.description || "");
  const drawT = () => {
    const rows = skills.filter((r) => (!job || r.job === job) && (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!buffsOnly || isBuff(r)));
    draw(html`${scanPanel(job || "All skills", rows, skills.length, [["Icon", (r) => !!r.icon_url], ["Max level", (r) => r.max_level != null], ["Description", (r) => !!r.description]], "skills")}${tableView({ columns: SKILL_COLS, rows, sort: st })}`, $("#sk-table"));
  };
  fresh(tile("Skills", html`<div class="filters"><label class="field"><span class="field__label">Search</span><input id="sk-q" type="search" placeholder="name…"></label>
    <label class="field"><span class="field__label">Job</span><select id="sk-job">${jobs.map((j) => html`<option value=${j}>${j || "All jobs"}</option>`)}</select></label>
    <label class="check"><input type="checkbox" id="sk-buff"> Buffs and timed skills only</label></div><div id="sk-table"></div>`, { sub: `${skills.length} skills from meowdb (${d.updated_at ? "saved " + ago(d.updated_at) : ""})` }), host);
  $("#sk-q").addEventListener("input", (e) => { q = /** @type {any} */ (e.target).value; drawT(); });
  $("#sk-job").addEventListener("change", (e) => { job = /** @type {any} */ (e.target).value; drawT(); });
  $("#sk-buff").addEventListener("change", (e) => { buffsOnly = /** @type {any} */ (e.target).checked; drawT(); });
  drawT(); bindSort($("#sk-table"), st, drawT); enhanceInputs(host);
}
