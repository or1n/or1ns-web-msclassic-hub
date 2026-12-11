// Data Hub: the physical form of the hub's database. Browse every item by the game's own categories, look at every parameter and source,
// the meowdb card, the market (listings, sales, history), buffs and the reference pages captured from other sites.
import { initShell } from "/shared/js/shell.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { esc, fmt, meso, ago, tile, table, bindSort, nxPer1k } from "/shared/js/bento.mjs";
import { listingInfo } from "/shared/js/listing-info.mjs";
import { getNewData } from "/shared/js/hub.mjs";
import { mountVariantPanel } from "/shared/js/variant-panel.mjs";

const $ = (s, r = document) => r.querySelector(s);
const HUB = "http://127.0.0.1:8770";
const get = async (path) => { const r = await fetch(path, { cache: "no-store" }); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); };
const status = (t) => { $("#status").textContent = t; };
const iconSrc = (u) => (/^https?:/.test(u) ? u : HUB + u);   // icons from meowdb or cozy are full links; ours are relative
const icon = (i, cls = "") => (i.icon_url ? `<img class="${cls}" src="${esc(iconSrc(i.icon_url))}" alt="" loading="lazy">` : `<span class="noicon ${cls}" title="No icon yet">?</span>`);

const S = { open: new Set(["Equip"]), top: "Equip", sub: null, q: "", job: "", lvmin: "", lvmax: "", only: "", sort: "name", dir: "asc", offset: 0, limit: 100, rows: [], total: 0, tree: null };

// ---------- items ----------
async function loadTree() { S.tree = await get("/api/hub/tree"); }
async function loadItems(append = false) {
  const q = new URLSearchParams({ top: S.top || "", sub: S.sub || "", q: S.q, job: S.job, lvmin: S.lvmin, lvmax: S.lvmax, only: S.only, sort: S.sort, dir: S.dir, limit: S.limit, offset: append ? S.offset : 0 });
  const j = await get("/api/hub/items?" + q);
  S.rows = append ? S.rows.concat(j.items) : j.items; S.total = j.total; S.offset = S.rows.length;
}
function renderItems() {
  const host = $("#view-items");
  const tree = S.tree.tops.map((t) => `<button class="cat-top${S.top === t.name && !S.sub ? " is-on" : ""}" data-top="${esc(t.name)}" aria-expanded="${S.open.has(t.name)}"><span class="cat-chev${S.open.has(t.name) ? " is-open" : ""}" aria-hidden="true"></span>${esc(t.name)}<span class="cat-count">${fmt(t.count)}</span></button>${S.open.has(t.name) ? t.subs.map((s) => `<button class="cat-sub${S.sub === s.name && S.top === t.name ? " is-on" : ""}" data-top="${esc(t.name)}" data-sub="${esc(s.name ?? "")}">${esc(s.name || "(not sorted yet)")}<span class="cat-count">${fmt(s.count)}</span></button>`).join("") : ""}`).join("");
  host.innerHTML = `<div class="hub-grid">
    ${tile("Categories", `<div class="cat-tree" id="tree">${tree}</div>`, { sub: `${fmt(S.tree.total)} items` })}
    <div class="detail">
      ${tile(`${esc(S.top || "All")}${S.sub ? " · " + esc(S.sub) : ""}`, `<div class="filters">
        <label class="field"><span class="field__label">Search</span><input id="f-q" type="search" placeholder="name…" value="${esc(S.q)}"></label>
        <label class="field"><span class="field__label">Class</span><select id="f-job"><option value="">Any</option><option${S.job === "Thief" ? " selected" : ""}>Thief</option><option${S.job === "Any" ? " selected" : ""}>Any</option></select></label>
        <label class="field"><span class="field__label">Level from</span><input id="f-lv1" type="number" min="0" max="250" value="${esc(S.lvmin)}" placeholder="any"></label>
        <label class="field"><span class="field__label">to</span><input id="f-lv2" type="number" min="0" max="250" value="${esc(S.lvmax)}" placeholder="any"></label>
        <label class="field"><span class="field__label">Show</span><select id="f-only">${[["", "All"], ["priced", "With a price"], ["icon", "With an icon"], ["noicon", "Without an icon"], ["card", "With a meowdb card"]].map(([v, l]) => `<option value="${v}"${S.only === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      </div><div id="items-table"></div><div class="more-row" id="more"></div>`, { sub: `${fmt(S.total)} items match` })}
      <div id="item-detail"></div>
    </div></div>`;
  drawTable(); enhanceInputs(host);
  $("#tree").addEventListener("click", async (e) => { const t = e.target.closest("[data-top]"); if (!t) return; const top = t.dataset.top; if (t.dataset.sub !== undefined) { S.top = top; S.sub = t.dataset.sub || null; } else if (S.top === top && !S.sub) { S.open.has(top) ? S.open.delete(top) : S.open.add(top); renderItems(); return; } else { S.top = top; S.sub = null; S.open.add(top); } await loadItems(); renderItems(); });
  const apply = async () => { S.q = $("#f-q").value; S.job = $("#f-job").value; S.lvmin = $("#f-lv1").value; S.lvmax = $("#f-lv2").value; S.only = $("#f-only").value; await loadItems(); drawTable(); $("#view-items .tile__sub").textContent = `${fmt(S.total)} items match`; };
  let t = null; host.querySelector(".filters").addEventListener("input", () => { clearTimeout(t); t = setTimeout(apply, 250); }); host.querySelector(".filters").addEventListener("change", apply);
}
// Which parameters an item can hold, by category and sub-category. A parameter that does not hold is not a column and never counts as missing.
const PARAM_RULES = {
  level: (r) => r.top === "Equip" || /^(Throwing Star|Arrow|Bullet)$/.test(String(r.sub || "")),
  job: (r) => r.top === "Equip",
};
function drawTable() {
  const cols = [
    { key: "name", label: "Item", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.name)}</b></span>` },
    { key: "sub", label: "Type", cell: (r) => esc([r.group, r.sub].filter(Boolean).join(" · ") || "—") },
    { key: "level", label: "Lv", num: true, cell: (r) => (r.level ?? "—") }, { key: "job", label: "Class", cell: (r) => esc(r.job || "—") },
    { key: "game_id", label: "Game id", num: true, cell: (r) => (r.game_id ?? "—") },
    { key: "usual", label: "Usual price", num: true, cell: (r) => (r.usual != null ? meso(r.usual) : "—") },
    { key: "npc_price", label: "NPC", num: true, cell: (r) => (r.npc_price != null ? meso(r.npc_price) : "—") },
    { key: "listings", label: "Listed", num: true, cell: (r) => (r.listings ?? "—") },
    { key: "last_scanned", label: "Scanned", cell: (r) => (r.last_scanned ? esc(ago(r.last_scanned)) : "—") },
    { key: "flags", label: "Data", cell: (r) => `${r.has_card ? '<span class="pill pill--ok" title="meowdb card">card</span> ' : ""}${r.has_history ? '<span class="pill pill--ok" title="market history">history</span>' : ""}`, value: (r) => (r.has_card ? 1 : 0) + (r.has_history ? 1 : 0) },
  ];
  const sorts = { key: S.sort, dir: S.dir === "asc" ? 1 : -1 };
  // the scan panel: how many items, and for each parameter the share that has it. An item that does not hold a parameter at all
  // (a potion has no level or class) counts as complete for that parameter, so it never drags the share down.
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
  const rowsNow = S.rows || [];
  const n = rowsNow.length;
  // counts for the whole (sub)category come from the hub (filled in by fillGapButtons), not from the 100 rows loaded so far
  const chips = PARAMS.map(([key, label]) => `<span class="scan-chip" data-field="${key}"><small>${label}</small><b>…</b><span class="scan-bar"><i style="width:0%"></i></span><small></small></span>`).join("");
  const scope = `${esc(S.top || "All items")}${S.sub ? " · " + esc(S.sub) : ""}`;
  const actions = gapBar({ top: S.top || null, sub: S.sub || null });
  const panel = n ? `<div class="scan-panel" role="status"><div class="scan-panel__head"><b>${scope}</b> <span class="muted small">${fmt(n)} of ${fmt(S.total)} items</span></div><div class="scan-panel__params">${chips}</div>${actions}</div>` : "";
  // columns that do not hold for anything shown (a potion has no level or class) are left out
  const holds = (key) => !PARAMS.find((p) => p[0] === key) || rowsNow.some(PARAMS.find((p) => p[0] === key)[3]);
  const shown = cols.filter((c) => !({ level: "level", job: "job" })[c.key] || holds(c.key));
  $("#items-table").innerHTML = panel + table({ columns: shown, rows: S.rows, sort: null, filters: false, empty: "No item matches these filters." });
  if (n) fillGapButtons();
  $("#items-table").dataset.sortBound = "1";   // sorted by the hub (every page of results), not in the page
  const tb = $("#items-table table"); if (!tb) return;
  tb.querySelectorAll("tbody tr").forEach((tr, i) => { tr.classList.add("row-click"); tr.tabIndex = 0; tr.dataset.id = S.rows[i].id; });
  tb.querySelectorAll("th .tt-sort").forEach((b) => b.addEventListener("click", async () => { const k = b.dataset.sort; S.dir = S.sort === k && S.dir === "asc" ? "desc" : "asc"; S.sort = k; await loadItems(); drawTable(); }));
  tb.addEventListener("click", (e) => { const tr = e.target.closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); });
  tb.addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = e.target.closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); } });
  $("#more").innerHTML = S.rows.length < S.total ? `<button class="btn" id="more-btn">Show more (${fmt(S.total - S.rows.length)} left)</button>` : "";
  $("#more-btn")?.addEventListener("click", async () => { await loadItems(true); drawTable(); });
}

// ---------- per (sub)category: get icons, prices, price history and parameters for exactly what is on screen ----------
// One bar of buttons for any table. `scope` is { top, sub } for a category, or { ids } / { names } for exactly the rows shown.
function gapBar(scope) {
  return `<div class="scan-actions cluster" data-gaps data-scope="${esc(JSON.stringify(scope))}">
      <button class="btn btn--sm" type="button" data-gap="icon" title="Pictures from maplestory.io, or meowdb when maplestory.io has none">Get icons</button>
      <button class="btn btn--sm" type="button" data-gap="price" title="Current prices from cozy.markets, through the extension">Get price</button>
      <button class="btn btn--sm" type="button" data-gap="history" title="Price history from meowdb, through the extension">Get price history</button>
      <button class="btn btn--sm" type="button" data-gap="card" title="Description, type, level, class and game id from meowdb item cards">Get parameters</button>
      <span class="small muted" data-gap-msg role="status"></span></div>`;
}
async function fillGapButtons() {
  const label = { icon: "Get icons", price: "Get price", history: "Get price history", card: "Get parameters" };
  for (const bar of document.querySelectorAll("[data-gaps]")) {
    try { bar._gaps = await fetch(HUB + "/api/hub/gaps", { method: "POST", headers: { "Content-Type": "application/json" }, body: bar.dataset.scope }).then((x) => x.json()); } catch { continue; }
    // parameter chips of the same panel: the real count of items that have it, of the items that can have it
    bar.closest(".scan-panel")?.querySelectorAll("[data-field]").forEach((c) => {
      const f = bar._gaps.fields?.[c.dataset.field]; if (!f) return;
      if (!f.total) { c.hidden = true; return; }
      const pct = Math.round((100 * f.have) / f.total);
      c.querySelector("b").textContent = pct + "%"; c.querySelector("i").style.width = pct + "%";
      c.querySelector("small:last-child").textContent = `${fmt(f.have)} of ${fmt(f.total)}`;
      c.title = `${fmt(f.have)} of the ${fmt(f.total)} items that can have it`;
    });
    bar.querySelectorAll("[data-gap]").forEach((b) => {
      const g = bar._gaps[b.dataset.gap]; if (!g) return;
      const pct = g.total ? Math.round((100 * g.have) / g.total) : 100;
      b.textContent = `${label[b.dataset.gap]} · ${fmt(g.have)} of ${fmt(g.total)} (${pct}%)`;
      b.title = `${fmt(g.have)} of ${fmt(g.total)} items have it${g.ids.length ? `; ${fmt(g.ids.length)} to fetch` : ""}${g.skip ? `; ${fmt(g.skip)} cannot have it (not sold or no source)` : ""}`;
      b.disabled = !g.ids.length;
      if (g.no_id) b.title += ` · ${g.no_id} of the missing items have no meowdb id yet`;
    });
  }
}
async function runGap(kind, say, GAPS) {
  const g = GAPS?.[kind]; if (!g?.ids.length) return say("Nothing to fetch here.");
  const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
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
  const b = e.target.closest("[data-gap]"); if (!b) return;
  const bar = b.closest("[data-gaps]"), msg = bar?.querySelector("[data-gap-msg]");
  const say = (t) => { if (msg) msg.textContent = t; };
  b.disabled = true;
  try { await runGap(b.dataset.gap, say, bar?._gaps); } catch (err) { say(err.message); } finally { b.disabled = false; }
});

// ---------- one item, everything the hub knows ----------
async function openItem(id) {
  const box = $("#item-detail"); box.innerHTML = tile("Loading…", "<p class=\"empty\">Reading the item…</p>");
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  const d = await get("/api/hub/item/" + id), it = d.item, card = d.card;
  const statRows = Object.entries(d.stats).flatMap(([k, arr]) => arr.map((x) => ({ stat: k, value: x.raw ?? x.value, source: x.source, status: x.status || "", at: x.captured_at })));
  const where = (card?.buy || []).map((b) => ({ npc: b.npc, map: [b.map, b.town].filter(Boolean).join(" · "), price: b.price, state: b.active ? "open" : b.inactive_reason, src: b.price_source }));
  const drops = (card?.drops || []).map((x) => ({ monster: x.monster, lv: x.level, map: x.best_map || "—", share: x.share != null ? Math.round(x.share * 100) + "% (" + x.seen + "/" + x.spawns + ")" : "—", state: x.active ? "seen in Classic" : x.inactive_reason }));
  box.innerHTML = tile(esc(it.name), `<div class="detail">
      <div class="detail-head">${icon(it, "")}<dl class="kv">
        <dt>Category</dt><dd>${esc([it.top, it.group, it.sub].filter(Boolean).join(" › "))}</dd>
        <dt>Ids</dt><dd>hub ${it.id}${it.game_id ? " · game " + it.game_id : ""}${it.meowdb_id ? " · meowdb " + it.meowdb_id : ""}</dd>
        <dt>Level / class</dt><dd>${esc(it.level ?? "—")} / ${esc(it.job ?? "—")}</dd>
        <dt>Prices</dt><dd>usual ${it.usual != null ? meso(it.usual) : "—"} · lowest ${it.lowest != null ? meso(it.lowest) : "—"}${it.npc_price != null ? " · NPC " + meso(it.npc_price) : ""}</dd>
        <dt>Links</dt><dd><a href="${esc(d.links.cozy)}" target="_blank" rel="noopener">cozy.markets</a>${d.links.meowdb ? ` · <a href="${esc(d.links.meowdb)}" target="_blank" rel="noopener">meowdb</a>` : ""}</dd>
      </dl></div>
      <div class="cluster"><button class="btn btn--sm" id="d-icon" type="button" title="Find the game id and the picture on maplestory.io">Find icon</button><button class="btn btn--sm" id="d-data" type="button" title="Open this item on cozy.markets with the Chrome extension and read its prices, listings and history">Get data with the extension</button><span class="small muted" id="d-msg" role="status"></span></div>
      ${card?.description ? `<p>${esc(card.description)}</p>` : ""}
      ${card?.stacking ? `<p class="small muted">Buff slot: ${esc(card.stacking.slot || "—")} · cannot be used together with: ${esc((card.stacking.same_slot || []).join(", ") || "—")}</p>` : ""}
      <h3 class="small">Parameters from every source</h3>${statRows.length ? table({ columns: [{ key: "stat", label: "Parameter" }, { key: "value", label: "Value" }, { key: "source", label: "Source" }, { key: "status", label: "Status" }, { key: "at", label: "Read", cell: (r) => (r.at ? esc(ago(r.at)) : "—") }], rows: statRows }) : '<p class="empty">No parameters read yet for this item.</p>'}
      ${where.length ? `<h3 class="small">Where to buy</h3>${table({ columns: [{ key: "npc", label: "NPC" }, { key: "map", label: "Map" }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "src", label: "Price from" }, { key: "state", label: "In this release", cell: (r) => (r.state === "open" ? '<span class="pill pill--ok">open</span>' : `<span class="pill pill--off">${esc(r.state)}</span>`) }], rows: where })}` : ""}
      ${drops.length ? `<h3 class="small">Dropped by</h3>${table({ columns: [{ key: "monster", label: "Monster" }, { key: "lv", label: "Lv", num: true }, { key: "map", label: "Best map" }, { key: "share", label: "Seen" }, { key: "state", label: "Source", cell: (r) => (r.state === "seen in Classic" ? '<span class="pill pill--ok">Classic</span>' : `<span class="pill pill--off">${esc(r.state)}</span>`) }], rows: drops })}` : ""}
      <h3 class="small">Market now</h3>${d.listings.length ? `<p class="small muted">${d.scan ? `${d.scan.listing_count} listings read ${esc(ago(d.scan.captured_at))} (${esc(d.scan.window_label)}); the cheapest 25:` : ""}</p>${table({ columns: [{ key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "slots", label: "Slots", num: true, cell: (r) => r.slots ?? "—" }, { key: "stats", label: "Stats", cell: (r) => esc(Object.entries(r.stats).filter(([k]) => k !== "slots").map(([k, v]) => `${k} ${v}`).join(", ") || "—") }, { key: "where", label: "Where", cell: (r) => listingInfo({ ...r, price: null }, { price: false }), value: (r) => r.channel ?? 0 }], rows: d.listings })}` : '<p class="empty">No listing scan yet for this item.</p>'}
      <h3 class="small">Sales and history</h3>${d.snapshots.length ? `<p class="small">${d.snapshots.length} market snapshots; latest median ${meso(d.snapshots.at(-1).median)}, ${fmt(d.snapshots.at(-1).day_sold)} sold today, volume ${meso(d.snapshots.at(-1).day_volume)}.</p>` : '<p class="small muted">No history yet: every scan with the extension adds one snapshot.</p>'}
      ${d.sales.length ? table({ columns: [{ key: "sold_at", label: "Sold", cell: (r) => esc(ago(r.sold_at)), value: (r) => Date.parse(r.sold_at) }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "shop", label: "Seller", cell: (r) => esc(r.shop || "—") }, { key: "shop_title", label: "Shop", cell: (r) => esc(r.shop_title || "—") }, { key: "channel", label: "Where", cell: (r) => (r.channel != null ? "Ch " + r.channel : "—") + (r.room != null ? " · Room " + r.room : "") }], rows: d.sales.slice(0, 40) }) : ""}
    </div>`, { sub: `${esc(it.top)} · ${esc(it.sub || "")}` });
  enhanceInputs(box);
  itemExtras(it).then((h) => { if (h) $(".detail", box)?.insertAdjacentHTML("beforeend", h); });
  if (it.top === "Equip") { $(".detail", box)?.insertAdjacentHTML("beforeend", `<h3 class="small">Clean variants: buy, scroll, flip</h3><div id="d-variants"></div>`); const sl = String(it.sub || "").toLowerCase().replace(/s$/, ""); mountVariantPanel($("#d-variants"), { itemId: id, slot: { glove: "gloves", shoe: "shoes", earring: "earring" }[sl] || sl || null }); }
  $("#d-icon")?.addEventListener("click", async () => { $("#d-msg").textContent = "Looking for the icon…"; const r = await fetch(HUB + "/api/icons/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item_id: id }) }).then((x) => x.json()).catch(() => null); $("#d-msg").textContent = r ? (r.found ? "Icon saved." : "maplestory.io has no item with exactly this name.") : "The hub did not answer."; if (r?.found) openItem(id); });
  $("#d-data")?.addEventListener("click", async () => { $("#d-msg").textContent = "The extension opens the page and reads it…"; try { await getNewData({ kind: "items-scan", params: { ids: [id] } }, { onProgress: (t) => { $("#d-msg").textContent = t; } }); openItem(id); } catch (e) { $("#d-msg").textContent = e.message; } });
}

// What the market pages know of one item: Cash Shop insight (worn, sold ever, NX rate, forecast, advice), or the scrolls seen used on it.
let _ci = null, _su = null;
async function itemExtras(it) {
  const mg = (await get("/api/megaphone?name=" + encodeURIComponent(it.name)).catch(() => null))?.item;
  const mh = mg ? `<h3 class="small">Megaphones (kerning.gg)</h3><p class="small">7-day median: selling ${mg.sell_median ? meso(mg.sell_median) : "—"} (${mg.sell_players} players), buying ${mg.buy_median ? meso(mg.buy_median) : "—"} (${mg.buy_players} players); shouted by ${fmt(mg.shouted_by)} players. Read ${esc(ago(mg.captured_at))}.</p>` : "";
  return mh + (await itemExtras2(it));
}
async function itemExtras2(it) {
  const k = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (it.top === "Cash" || it.category === "Cash") {
    _ci ||= await get("/api/cash-insights").catch(() => null);
    const r = _ci?.items.find((x) => x.cozy_id === it.id || k(x.name) === k(it.name)); if (!r) return "";
    const v = (x) => (x == null ? "—" : fmt(x));
    return `<h3 class="small">Cash Shop insight</h3><dl class="kv"><dt>Worn</dt><dd>${v(r.worn)} all time · ${v(r.worn_7d)} in 7 days${r.worn_rank ? " · rank " + r.worn_rank : ""}</dd>
      <dt>Sold ever</dt><dd>${v(r.sold_total)} (meso.watch ${v(r.sold_sources.meso_watch)}, cozy ${v(r.sold_sources.cozy)}) · listed ever ${v(r.listed_now)}</dd>
      <dt>Volume</dt><dd>${r.volume ? meso(r.volume) : "—"}</dd>
      ${r.nx_rate ? `<dt>NX rate</dt><dd>${nxPer1k(r.nx_rate)} (${esc(r.nx_deal || "")}; the market is ${nxPer1k(_ci.nx_rate)})</dd>` : ""}
      <dt>In 30 days</dt><dd>${r.predict_30d ? meso(r.predict_30d) + ` (${r.predict_pct > 0 ? "+" : ""}${r.predict_pct}%)` : "—"}</dd>
      <dt>Advice</dt><dd><span class="pill ${r.action === "buy" ? "pill--ok" : r.action === "sell" ? "pill--off" : ""}">${esc(r.action)}</span> score ${r.score}/100${r.held ? ` · you hold ${r.held.qty}` : ""}</dd></dl>`;
  }
  _su ||= await get("/api/scroll-usage").catch(() => null);
  const u = _su?.items.find((x) => x.item_id === it.id); if (!u) return "";
  const sc = Object.entries(u.scrolls).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${esc(n)} ×${c}`).join(", ");
  return `<h3 class="small">Scrolls seen used</h3><p class="small">${u.sales} sold copies: ${u.avg_used} of ${u.base_slots} slots used on average, ${Math.round(u.clean_share * 100)}% clean.${sc ? " Likely scrolls: " + sc + "." : ""}</p>`;
}

// ---------- buffs ----------
async function renderBuffs() {
  const { buffs } = await get("/api/buffs");
  // a buff nobody can buy or loot (GM and inkwell buffs, Cider with no known source) has no market price: it never counts as missing one
  const sold = (b) => !/\b(GM|inkwell)\b/i.test(b.name) && (b.buy.length > 0 || b.drops.length > 0 || b.price != null);
  $("#view-buffs").innerHTML = tile("Buffs", scanPanel("Buffs", buffs, buffs.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null, sold], ["Duration", (r) => r.duration_min != null]], { names: buffs.map((b) => b.name), no_price: buffs.filter((b) => !sold(b)).map((b) => b.name) }) + table({ columns: [
    { key: "name", label: "Buff", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.name)}</b></span>` },
    { key: "effects", label: "Effect", cell: (r) => esc(r.effects.map((e) => `${e.label} +${e.value}${e.pct ? "%" : ""}`).join(", ")), value: (r) => r.effects[0]?.value ?? 0 },
    { key: "duration_min", label: "Lasts", num: true, cell: (r) => r.duration_min + " min" },
    { key: "price", label: "Market", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") },
    { key: "conflicts_with", label: "Cannot be used with", cell: (r) => esc(r.conflicts_with.join(", ") || "—"), value: (r) => r.conflicts_with.length },
    { key: "buy", label: "Shops", cell: (r) => `${r.buy.filter((b) => b.active).length} open / ${r.buy.length}`, value: (r) => r.buy.length },
    { key: "drops", label: "Drops", cell: (r) => `${r.drops.filter((d) => d.active).length} Classic / ${r.drops.length}`, value: (r) => r.drops.length },
  ], rows: buffs }), { sub: "Inactive shops (not open in this release, COT2) and drops (MSEA, not seen in Classic) are kept and marked, ready for when they open." });
}

// ---------- cash shop: crate runs with release dates, prices and every item with its rate ----------
async function renderCrates() {
  const host = $("#view-crates");
  let idx; try { idx = await get("/api/crate-index"); } catch { host.innerHTML = tile("Cash shop", '<p class="empty">No cash shop data yet: open the nexon.com/maplestory sale and rates pages with the Chrome extension.</p>'); return; }
  const day = (d) => { if (!d) return "—"; const x = new Date(d.replace("~", "")); return `${x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} '${String(x.getUTCFullYear()).slice(2)}`; };
  const sc = { key: "start", dir: 1 }, si = { key: "released", dir: 1 };
  const ccols = [
    { key: "crate", label: "Crate", cell: (r) => (r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener" title="The official sale page on nexon.com">${esc(r.crate)}</a>` : esc(r.crate)) }, { key: "rates", label: "Rates", cell: (r) => (r.rates_url ? `<a href="${esc(r.rates_url)}" target="_blank" rel="noopener">post</a>` : "—"), value: (r) => (r.rates_url ? 1 : 0) }, { key: "period", label: "Period", num: true, cell: (r) => (r.period ?? "—") }, { key: "start", label: "Released", cell: (r) => esc(day(r.start)), value: (r) => r.start || "" }, { key: "end", label: "Ended", cell: (r) => esc(day(r.end)), value: (r) => r.end || "" },
    { key: "price", label: "Price (1)", num: true, cell: (r) => (r.prices?.[0] ? esc(fmt(r.prices[0].amount)) + " NX" : "—"), value: (r) => r.prices?.[0]?.amount ?? 0 },
    { key: "n", label: "Items", num: true, cell: (r) => r.items.length, value: (r) => r.items.length },
    { key: "rated", label: "With a rate", num: true, cell: (r) => r.items.filter((i) => i.rate != null).length, value: (r) => r.items.filter((i) => i.rate != null).length }];
  const icols = [{ key: "name", label: "Item" }, { key: "released", label: "Released", cell: (r) => esc(day(r.released)), value: (r) => r.released || "" }, { key: "rate", label: "Rate", num: true, cell: (r) => (r.rate != null ? +(r.rate * 100).toFixed(2) + "%" : "—"), value: (r) => r.rate ?? -1 }, { key: "crates", label: "Crates", cell: (r) => esc(r.crates.join(", ")) }];
  host.innerHTML = tile("Crates", '<div id="cr-table"></div>', { sub: "From nexon.com: each crate ran for two weeks (7 days to open afterwards). Items stay in the game for good and can be sold when unworn." })
    + tile("Items", '<div id="ci-table"></div>', { sub: `${idx.items.length} items from ${idx.crates.length} crate runs.` });
  const drawC = () => { $("#cr-table").innerHTML = table({ columns: ccols, rows: idx.crates, sort: sc }); }, drawI = () => { $("#ci-table").innerHTML = scanPanel("Cash shop items", idx.items, idx.items.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null || r.usual != null], ["Level", (r) => r.level != null, (r) => r.level != null]], { names: idx.items.map((i) => i.name) }) + table({ columns: icols, rows: idx.items, sort: si }); };
  drawC(); drawI(); bindSort($("#cr-table"), sc, drawC); bindSort($("#ci-table"), si, drawI);
}

// Market: the whole market per item type, every Cash Shop item with what the hub knows of it (worn, sold, volume, NX rate, forecast),
// what one crate is worth, and which scrolls the sold equips show were used.
async function renderMarket() {
  const host = $("#view-market"); host.innerHTML = tile("Market", '<p class="empty">Reading the hub…</p>');
  const [t, ci, su] = await Promise.all([get("/api/market-by-type"), get("/api/cash-insights"), get("/api/scroll-usage")].map((p) => p.catch(() => null)));
  const pctc = (v) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v}%`);
  host.innerHTML = tile("By item type", '<div id="mk-types"></div>', { sub: "Every listing and sale cozy.markets has seen, per type. Volume = sold × usual price; sell-through = sold ÷ listed." })
    + (ci ? tile("Crates", '<div id="mk-crates"></div>', { sub: `What one crate is worth on average (drop rate × price now) against its NX price at ${nxPer1k(ci.nx_rate)}, the median of the items sold for NX.` }) : "")
    + (ci ? tile("Cash Shop items", '<div id="mk-cash"></div>', { sub: `Worn = characters wearing it (ClassicRank; a worn copy can never be traded). Sold ever = the highest of cozy.markets and meso.watch. Forecast = 30 days, its own trend pulled half way to the Cash Shop average (${pctc(Math.round(ci.avg_growth_d * 1000) / 10)} a day). Advice compares it with the average item.` }) : "")
    + (su ? tile("Scrolls used on sold equips", '<div id="mk-scrolls"></div>', { sub: `From ${fmt(su.sales_read)} sales with stats: slots used, and the stat the base item never has split into the most likely scroll tiers.` }) : "");
  const st = { key: "volume", dir: -1 }, sc = { key: "ev_ratio", dir: -1 }, si = { key: "score", dir: -1 }, ss = { key: "used", dir: -1 };
  const dT = () => { $("#mk-types").innerHTML = table({ sort: st, rows: t?.types || [], columns: [{ key: "type", label: "Type" }, { key: "items", label: "Items", num: true }, { key: "listed", label: "Listed ever", num: true, cell: (r) => fmt(r.listed) }, { key: "sold", label: "Sold ever", num: true, cell: (r) => fmt(r.sold) }, { key: "sell_through", label: "Sell-through", num: true, cell: (r) => (r.sell_through == null ? "—" : r.sell_through + "%") }, { key: "volume", label: "Volume", num: true, cell: (r) => meso(r.volume) }, { key: "volume_share", label: "Share", num: true, cell: (r) => r.volume_share + "%" }] }); };
  const dC = () => { if (ci) $("#mk-crates").innerHTML = table({ sort: sc, rows: ci.crates, columns: [{ key: "name", label: "Crate", cell: (r) => esc(r.name + (r.label ? ` (${r.label})` : "")) }, { key: "price_nx", label: "NX", num: true, cell: (r) => fmt(r.price_nx) }, { key: "ev_meso", label: "Worth of one", num: true, cell: (r) => meso(r.ev_meso) }, { key: "cost_meso", label: "NX in meso", num: true, cell: (r) => (r.cost_meso ? meso(r.cost_meso) : "—") }, { key: "ev_ratio", label: "Worth ÷ cost", num: true, cell: (r) => (r.ev_ratio == null ? "—" : `<span class="${r.ev_ratio >= 1 ? "up" : "down"}">${r.ev_ratio}×</span>`) }] }); };
  const dI = () => { if (ci) $("#mk-cash").innerHTML = table({ sort: si, rows: ci.items.filter((x) => x.price), columns: [{ key: "name", label: "Item", cell: (r) => esc(r.name) + (r.held ? ` <span class="pill pill--ok" title="In your NX Portfolio">×${r.held.qty}</span>` : "") }, { key: "price", label: "Price", num: true, cell: (r) => meso(r.price) }, { key: "worn", label: "Worn", num: true, cell: (r) => fmt(r.worn ?? "—") }, { key: "worn_7d", label: "Worn 7d", num: true, cell: (r) => fmt(r.worn_7d ?? "—") }, { key: "sold_total", label: "Sold ever", num: true, cell: (r) => fmt(r.sold_total ?? "—") }, { key: "listed_now", label: "Listed ever", num: true, cell: (r) => fmt(r.listed_now ?? "—") }, { key: "volume", label: "Volume", num: true, cell: (r) => (r.volume ? meso(r.volume) : "—") }, { key: "nx_rate", label: "NX / 🪙1K", num: true, value: (r) => (r.nx_rate ? 1000 / r.nx_rate : null), cell: (r) => (r.nx_rate ? nxPer1k(r.nx_rate) + (r.nx_deal && r.nx_deal !== "fair" ? ` <span class="small">${esc(r.nx_deal)}</span>` : "") : "—") }, { key: "predict_pct", label: "30 days", num: true, cell: (r) => pctc(r.predict_pct) }, { key: "score", label: "Advice", num: true, cell: (r) => `<span class="pill ${r.action === "buy" ? "pill--ok" : r.action === "sell" ? "pill--off" : ""}" title="score ${r.score}/100">${esc(r.action)}</span>` }] }); };
  const dS = () => { if (su) $("#mk-scrolls").innerHTML = su.scrolls.length ? table({ sort: ss, rows: su.scrolls, columns: [{ key: "scroll", label: "Scroll" }, { key: "used", label: "Seen used", num: true }, { key: "on_items", label: "On items", num: true }] }) : '<p class="empty">No sold equips with stats yet: the cozy.markets history job adds them.</p>'; };
  dT(); dC(); dI(); dS();
  bindSort($("#mk-types"), st, dT); if (ci) { bindSort($("#mk-crates"), sc, dC); bindSort($("#mk-cash"), si, dI); } if (su) bindSort($("#mk-scrolls"), ss, dS);
}

// The scan panel for any table: how many rows, and the share of rows that have each field. A row that does not hold a field counts as complete.
// The "Get missing data" button of a scan panel: what it fetches is set by `missing` (see the click handler in main()).
function missingBtn(missing) { return missing ? `<button class="btn btn--sm" data-missing="${esc(missing)}" type="button">Get missing data</button>` : ""; }
function scanPanel(title, rows, total, fields, missing = "") {
  const n = rows.length;
  // with a scope, icon and price are counted by the hub on the buttons below: no second, different number above them
  const scopedNow = missing && typeof missing === "object";
  const chips = fields.filter(([label]) => !(scopedNow && /^(Icon|Price)$/.test(label))).map(([label, has, applies]) => {
    // the real count: rows that have it, of the rows that can have it (rows that cannot are left out, never counted as done)
    const app = applies ? rows.filter(applies).length : n;
    if (!app) return "";
    const ok = rows.filter((r) => (!applies || applies(r)) && has(r)).length;
    const pct = Math.round((ok / app) * 100);
    return `<span class="scan-chip" title="${ok} of the ${app} rows that can have it"><small>${label}</small><b>${pct}%</b><span class="scan-bar"><i style="width:${pct}%"></i></span><small>${fmt(ok)} of ${fmt(app)}</small></span>`;
  }).join("");
  // `missing` is a scope ({ names } or { ids }) for the per-table buttons, or a word for a source with no automatic fetch (skills)
  const scoped = missing && typeof missing === "object";
  if (scoped && n) setTimeout(fillGapButtons, 0);
  return n ? `<div class="scan-panel" role="status"><div class="scan-panel__head"><b>${esc(title)}</b> <span class="muted small">${fmt(n)} of ${fmt(total ?? n)} rows</span> ${scoped ? "" : missingBtn(missing)}</div><div class="scan-panel__params">${chips}</div>${scoped ? gapBar(missing) : ""}</div>` : "";
}

// ---------- crafting recipes ----------
async function renderCrafting() {
  const host = $("#view-crafting");
  let d; try { d = await get("/api/crafting"); } catch { host.innerHTML = tile("Crafting", '<p class="empty">No recipes yet: open meowdb.com/msclassic/crafting with every discipline expanded.</p>'); return; }
  const st = { key: "level", dir: 1 }; let disc = "";
  const cols = [{ key: "name", label: "Recipe", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.name)}</b></span>` }, { key: "discipline", label: "Discipline" }, { key: "kind", label: "Kind" }, { key: "level", label: "Level", num: true }, { key: "exp", label: "EXP", num: true },
    { key: "ingredients", label: "Ingredients", cell: (r) => r.ingredients.map((x) => `<span class="icon-cell icon-cell--sm">${icon(x, "icon-sm")}${esc(x.name)} ×${x.qty}</span>`).join("<br>"), value: (r) => r.ingredients.length }, { key: "cost", label: "Fee", num: true, cell: (r) => (r.cost != null ? meso(r.cost) : "—") }];
  const draw = () => { const rs = d.recipes.filter((r) => !disc || r.discipline === disc); $("#cf-table").innerHTML = scanPanel(disc || "All recipes", rs, d.recipes.length, [["Icon", (r) => !!r.icon_url], ["Ingredients with icon", (r) => r.ingredients.every((x) => x.icon_url), (r) => r.ingredients.length > 0], ["Fee", (r) => r.cost != null]], { names: [...new Set(rs.flatMap((r) => [r.name, ...r.ingredients.map((x) => x.name)]))] }) + table({ columns: cols, rows: rs, sort: st }); };
  host.innerHTML = tile("Crafting recipes", `<div class="chips-row" id="cf-disc">${["", ...new Set(d.recipes.map((r) => r.discipline))].map((x) => `<button type="button" class="chip-btn${x === "" ? " is-on" : ""}" data-disc="${esc(x)}">${x || "All"}</button>`).join("")}</div><div id="cf-table"></div>`, { sub: `${d.recipes.length} recipes (level 10 is not open yet). Source: meowdb.` });
  draw(); bindSort($("#cf-table"), st, draw);
  $("#cf-disc").addEventListener("click", (e) => { const b = e.target.closest("[data-disc]"); if (!b) return; disc = b.dataset.disc; $("#cf-disc").querySelectorAll(".chip-btn").forEach((x) => x.classList.toggle("is-on", x === b)); draw(); });
}

// ---------- NPC shops ----------
async function renderShops() {
  const host = $("#view-shops");
  let d; try { d = await get("/api/npc-shops"); } catch { host.innerHTML = tile("NPC shops", '<p class="empty">No shop data yet: open meowdb.com/msclassic/npc-shops with the extension.</p>'); return; }
  // the icon of each item: from the hub's item list by name (shop lines carry only the name)
  let iconByName = {}; try { for (const it of (await get("/api/items?limit=4000")).items || []) if (it.icon_url && !iconByName[it.name.toLowerCase()]) iconByName[it.name.toLowerCase()] = it.icon_url; } catch { /* icons are optional */ }
  const rows = d.shops.flatMap((s) => s.items.map((it) => ({ item: it.name, icon_url: iconByName[String(it.name).toLowerCase()] || null, price: it.price, rank: it.rank || "—", shop: s.title, town: s.town, map: s.map, open: s.active })));
  const st = { key: "item", dir: 1 };
  const cols = [{ key: "item", label: "Item", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.item)}</b></span>` }, { key: "price", label: "Price", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") }, { key: "rank", label: "Needs" }, { key: "shop", label: "Shop" }, { key: "town", label: "Town" }, { key: "map", label: "Map" }];
  // two filters: citizenship shops (the item needs a citizenship grade) or regular ones, and the town (the area)
  let kind = "all", area = "all";
  const towns = [...new Set(rows.map((r) => r.town).filter(Boolean))].sort();
  const draw = () => {
    const shown = rows.filter((r) => (kind === "all" || (kind === "citizen" ? r.rank !== "—" : r.rank === "—")) && (area === "all" || r.town === area));
    $("#sh-table").innerHTML = scanPanel(kind === "all" ? "All shops" : kind === "citizen" ? "Citizenship shops" : "Regular shops", shown, rows.length, [["Icon", (r) => !!r.icon_url], ["Price", (r) => r.price != null], ["Needs (citizenship)", (r) => r.rank !== "—", (r) => kind === "citizen"]], { names: [...new Set(shown.map((r) => r.item))] }) + table({ columns: cols, rows: shown, sort: st });
    $("#sh-count").textContent = `${shown.length} items shown`;
  };
  host.innerHTML = tile("NPC shops", `<div class="filters" id="sh-filters"><span class="seg" role="group" aria-label="Kind of shop"><button type="button" class="seg__btn is-active" data-kind="all">All</button><button type="button" class="seg__btn" data-kind="citizen">Citizenship</button><button type="button" class="seg__btn" data-kind="regular">Regular</button></span><label class="field"><span class="field__label">Area (town)</span><select id="sh-area"><option value="all">All areas</option>${towns.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}</select></label><span id="sh-count" class="small muted"></span></div><div id="sh-table"></div>`, { sub: `${rows.length} items in ${d.shops.length} shops. “Needs” is the citizenship grade (in the shop's own town).` });
  $("#sh-filters").addEventListener("click", (e) => { const b = e.target.closest("[data-kind]"); if (!b) return; kind = b.dataset.kind; $("#sh-filters").querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("is-active", x === b)); draw(); });
  $("#sh-area").addEventListener("change", (e) => { area = e.target.value; draw(); });
  draw(); bindSort($("#sh-table"), st, draw);
}

// ---------- reference pages ----------
async function renderReference() {
  const { pages } = await get("/api/reference");
  const host = $("#view-reference");
  host.innerHTML = tile("Reference pages", table({ columns: [{ key: "title", label: "Page", cell: (r) => `<a href="#" data-ref="${esc(r.site)}/${esc(r.slug)}">${esc(r.title || r.slug)}</a>` }, { key: "site", label: "Site" }, { key: "chars", label: "Text", num: true, cell: (r) => fmt(r.chars) + " chars" }, { key: "sources", label: "Scripts / styles", num: true }, { key: "captured_at", label: "Captured", cell: (r) => esc(ago(r.captured_at)) }], rows: pages }), { sub: "Pages captured from other sites with the Chrome extension: readable text, headings, and every script and stylesheet." }) + '<div id="ref-view"></div>';
  host.addEventListener("click", async (e) => { const a = e.target.closest("[data-ref]"); if (!a) return; e.preventDefault(); const [site, slug] = a.dataset.ref.split("/"); const j = await get(`/api/reference/${site}/${slug}`); $("#ref-view").innerHTML = tile(esc(j.title || slug), `<p class="small"><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.url)}</a> · captured ${esc(ago(j.captured_at))} · ${j.sources.length} scripts / styles saved in <code>${esc(j.capture_dir)}</code></p><pre class="ref-text">${esc(j.text)}</pre>`); $("#ref-view").scrollIntoView({ behavior: "smooth" }); });
}

// ---------- data health ----------
async function renderHealth() {
  const host = $("#view-health");
  const counts = await Promise.all(["", "priced", "icon", "noicon", "card"].map((o) => get("/api/hub/items?limit=1&only=" + o)));
  const [n, priced, icons, noicons, cards] = counts.map((x) => x.total);
  const tree = await get("/api/hub/tree");
  const rows = tree.tops.map((t) => ({ name: t.name, count: t.count }));
  host.innerHTML = tile("Data health", `<div class="kpis kpis--block">${[[n, "items"], [priced, "with a price"], [icons, "with an icon"], [noicons, "without an icon"], [cards, "with a meowdb card"]].map(([v, l]) => `<div class="kpi"><b>${fmt(v)}</b><small>${l}</small></div>`).join("")}</div>
    <div class="cluster"><button class="btn btn--primary btn--sm" id="h-icons" type="button">Fetch missing icons now (maplestory.io)</button><button class="btn btn--sm" id="h-ing" type="button" title="The extension reads the market price of every crafting ingredient on cozy.markets, so the Sin Builder can tell craft from buy">Get crafting ingredient prices</button><button class="btn btn--sm" id="h-ext" type="button" title="The Chrome extension opens the items without a price on cozy.markets and reads them">Get missing prices with the extension</button><span class="small muted" id="h-msg" role="status"></span></div>
    <h3 class="small">Per category</h3>${table({ columns: [{ key: "name", label: "Category" }, { key: "count", label: "Items", num: true }, { key: "fix", label: "Fix", cell: (r) => `<button class="btn btn--sm" data-fix-icons="${esc(r.name)}" type="button">Icons</button> <button class="btn btn--sm" data-fix-prices="${esc(r.name)}" type="button">Prices</button>` }], rows })}`, { sub: "What the Wiki holds and what is still missing, with a button to fix each part." });
  const msg = (t) => { $("#h-msg").textContent = t; };
  const loopIcons = async () => { for (let i = 0; i < 40; i++) { const r = await fetch(HUB + "/api/icons/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit: 300 }) }).then((x) => x.json()); msg(`Icons: ${fmt(r.total - r.left)} of ${fmt(r.total)} items have one (${Math.round(100 * (r.total - r.left) / r.total)}%). This round: ${fmt(r.found)} found (${fmt(r.meowdb)} from meowdb), ${fmt(r.missed)} with no match by name on maplestory.io.`); if (!r.tried) break; } };
  $("#h-icons").addEventListener("click", async () => { msg("Fetching icons…"); await loopIcons().catch((e) => msg(e.message)); renderHealth(); });
  const scan = async (top) => { const j = await get(`/api/hub/items?top=${encodeURIComponent(top || "")}&limit=60&only=noprice`); const ids = j.items.map((x) => x.id); if (!ids.length) return msg("Nothing to fetch there."); msg(`The extension reads ${ids.length} items…`); try { await getNewData({ kind: "items-scan", params: { ids } }, { onProgress: msg }); msg("Done: the prices are in the hub."); } catch (e) { msg(e.message); } };
  $("#h-ext").addEventListener("click", () => scan(""));
  $("#h-ing").addEventListener("click", async () => { const d = await get("/api/crafting/ingredients"), ids = d.ingredients.filter((x) => x.id && x.usual == null).map((x) => x.id); if (!ids.length) return msg(`${d.priced} of ${d.total} ingredients have a price already.`); msg(`The extension reads ${ids.length} ingredients…`); try { await getNewData({ kind: "items-scan", params: { ids } }, { onProgress: msg }); msg("Done: the ingredient prices are in the hub."); } catch (e) { msg(e.message); } });
  host.addEventListener("click", async (e) => { const i = e.target.closest("[data-fix-icons]"), p = e.target.closest("[data-fix-prices]"); if (i) { msg("Fetching icons…"); await loopIcons().catch((x) => msg(x.message)); } else if (p) scan(p.dataset.fixPrices); });
}

// ---------- plumbing ----------
function switchView(v) {
  drawWikiNav(document.querySelector(".hub-tabs"), v, switchView);
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("is-active", s.id === "view-" + v));
  if (v === "skills") renderSkills(); else if (v === "buffs") renderBuffs(); else if (v === "crates") renderCrates(); else if (v === "market") renderMarket(); else if (v === "crafting") renderCrafting(); else if (v === "shops") renderShops(); else if (v === "reference") renderReference(); else if (v === "health") renderHealth();
  try { history.replaceState(null, "", "#" + v); } catch { /* ignore */ }
}
// "Get missing data" on a scan panel: fetches what that panel is missing, or says where it comes from.
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-missing]"); if (!b) return;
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
  await initShell({ appId: "wiki", liveInputs: true, defaultNav: "left", defaultShape: "soft", footer: { about: "Everything the MSClassic hub holds, read-only. Your data stays on your computer.", sources: [{ name: "cozy.markets", url: "https://cozy.markets/", used: "Items, prices, listings, sales" }, { name: "meowdb", url: "https://meowdb.com/msclassic", used: "Item cards, formulas, guides" }] } });
  drawWikiNav(document.querySelector(".hub-tabs"), "items", switchView);
  status("Loading…");
  try { await loadTree(); await loadItems(); renderItems(); status(`${fmt(S.tree.total)} items in the hub.`); } catch (e) { status("The hub is off or too old: " + e.message); }
  const h = (location.hash || "").slice(1); if (["buffs", "crates", "crafting", "shops", "reference", "health", "skills"].includes(h)) switchView(h);
}
main().catch((e) => { console.error(e); status("Error: " + e.message); });

// ---------- the full skill catalog (every skill of the Classic world, from meowdb) ----------
async function renderSkills() {
  const host = $("#view-skills");
  let d; try { d = await get("/api/skills"); } catch { host.innerHTML = tile("Skills", '<p class="empty">The skill catalog is not in the hub yet.</p>'); return; }
  const skills = d.skills || [];
  if (!skills.length) { host.innerHTML = tile("Skills", '<p class="empty">No skills saved yet.</p>'); return; }
  const jobs = ["", ...new Set(skills.map((s) => s.job).filter(Boolean))];
  const st = { key: "job", dir: 1 };
  let job = "", q = "", buffsOnly = false;
  const cols = [
    { key: "name", label: "Skill", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.name)}</b></span>` },
    { key: "job", label: "Job", cell: (r) => esc(r.job || "—") },
    { key: "rank", label: "Rank", cell: (r) => esc(r.rank || "—") },
    { key: "max_level", label: "Max lv", num: true, cell: (r) => r.max_level ?? "—" },
    { key: "cooldown", label: "Cooldown", cell: (r) => esc(r.cooldown || "—") },
    { key: "duration", label: "Duration", cell: (r) => esc(r.duration || "—") },
    { key: "description", label: "What it does", cell: (r) => esc(r.description || "—") },
  ];
  const isBuff = (r) => /(booster|haste|sight|blessing|meditation|rage|boost|shout|magic guard|mastery|potion)/i.test(r.name) || !!r.duration || /for d+ (sec|min)/i.test(r.description || "");
  const draw = () => {
    const rows = skills.filter((r) => (!job || r.job === job) && (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!buffsOnly || isBuff(r)));
    $("#sk-table").innerHTML = scanPanel(job || "All skills", rows, skills.length, [["Icon", (r) => !!r.icon_url], ["Max level", (r) => r.max_level != null], ["Description", (r) => !!r.description]], "skills") + table({ columns: cols, rows, sort: st });
  };
  host.innerHTML = tile("Skills", `<div class="filters"><label class="field"><span class="field__label">Search</span><input id="sk-q" type="search" placeholder="name…"></label>
    <label class="field"><span class="field__label">Job</span><select id="sk-job">${jobs.map((j) => `<option value="${esc(j)}">${j ? esc(j) : "All jobs"}</option>`).join("")}</select></label>
    <label class="check"><input type="checkbox" id="sk-buff"> Buffs and timed skills only</label></div><div id="sk-table"></div>`, { sub: `${skills.length} skills from meowdb (${d.updated_at ? "saved " + ago(d.updated_at) : ""})` });
  $("#sk-q").addEventListener("input", (e) => { q = e.target.value; draw(); });
  $("#sk-job").addEventListener("change", (e) => { job = e.target.value; draw(); });
  $("#sk-buff").addEventListener("change", (e) => { buffsOnly = e.target.checked; draw(); });
  draw(); enhanceInputs(host);
}
