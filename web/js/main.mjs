// Data Hub: the physical form of the hub's database. Browse every item by the game's own categories, look at every parameter and source,
// the meowdb card, the market (listings, sales, history), buffs and the reference pages captured from other sites.
import { initShell } from "/shared/js/shell.mjs";
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { esc, fmt, meso, ago, tile, table, bindSort } from "/shared/js/bento.mjs";
import { listingInfo } from "/shared/js/listing-info.mjs";

const $ = (s, r = document) => r.querySelector(s);
const HUB = "http://127.0.0.1:8770";
const get = async (path) => { const r = await fetch(path, { cache: "no-store" }); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); };
const status = (t) => { $("#status").textContent = t; };
const icon = (i, cls = "") => (i.icon_url ? `<img class="${cls}" src="${esc(HUB + i.icon_url)}" alt="" loading="lazy">` : `<span class="noicon ${cls}" title="No icon yet">?</span>`);

const S = { top: "Equip", sub: null, q: "", job: "", lvmin: "", lvmax: "", only: "", sort: "name", dir: "asc", offset: 0, limit: 100, rows: [], total: 0, tree: null };

// ---------- items ----------
async function loadTree() { S.tree = await get("/api/hub/tree"); }
async function loadItems(append = false) {
  const q = new URLSearchParams({ top: S.top || "", sub: S.sub || "", q: S.q, job: S.job, lvmin: S.lvmin, lvmax: S.lvmax, only: S.only, sort: S.sort, dir: S.dir, limit: S.limit, offset: append ? S.offset : 0 });
  const j = await get("/api/hub/items?" + q);
  S.rows = append ? S.rows.concat(j.items) : j.items; S.total = j.total; S.offset = S.rows.length;
}
function renderItems() {
  const host = $("#view-items");
  const tree = S.tree.tops.map((t) => `<button class="cat-top${S.top === t.name && !S.sub ? " is-on" : ""}" data-top="${esc(t.name)}">${esc(t.name)}<span class="cat-count">${fmt(t.count)}</span></button>${S.top === t.name ? t.subs.map((s) => `<button class="cat-sub${S.sub === s.name ? " is-on" : ""}" data-sub="${esc(s.name ?? "")}">${esc(s.name || "(not sorted yet)")}<span class="cat-count">${fmt(s.count)}</span></button>`).join("") : ""}`).join("");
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
  $("#tree").addEventListener("click", async (e) => { const t = e.target.closest("[data-top]"), s = e.target.closest("[data-sub]"); if (t) { S.top = t.dataset.top; S.sub = null; } else if (s) S.sub = s.dataset.sub || null; else return; await loadItems(); renderItems(); });
  const apply = async () => { S.q = $("#f-q").value; S.job = $("#f-job").value; S.lvmin = $("#f-lv1").value; S.lvmax = $("#f-lv2").value; S.only = $("#f-only").value; await loadItems(); drawTable(); $("#view-items .tile__sub").textContent = `${fmt(S.total)} items match`; };
  let t = null; host.querySelector(".filters").addEventListener("input", () => { clearTimeout(t); t = setTimeout(apply, 250); }); host.querySelector(".filters").addEventListener("change", apply);
}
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
  $("#items-table").innerHTML = table({ columns: cols, rows: S.rows, sort: null, empty: "No item matches these filters." });
  const tb = $("#items-table table"); if (!tb) return;
  tb.querySelectorAll("tbody tr").forEach((tr, i) => { tr.classList.add("row-click"); tr.tabIndex = 0; tr.dataset.id = S.rows[i].id; });
  tb.querySelectorAll("th .tt-sort").forEach((b) => b.addEventListener("click", async () => { const k = b.dataset.sort; S.dir = S.sort === k && S.dir === "asc" ? "desc" : "asc"; S.sort = k; await loadItems(); drawTable(); }));
  tb.addEventListener("click", (e) => { const tr = e.target.closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); });
  tb.addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = e.target.closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); } });
  $("#more").innerHTML = S.rows.length < S.total ? `<button class="btn" id="more-btn">Show more (${fmt(S.total - S.rows.length)} left)</button>` : "";
  $("#more-btn")?.addEventListener("click", async () => { await loadItems(true); drawTable(); });
}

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
}

// ---------- buffs ----------
async function renderBuffs() {
  const { buffs } = await get("/api/buffs");
  $("#view-buffs").innerHTML = tile("Buffs", table({ columns: [
    { key: "name", label: "Buff", cell: (r) => `<span class="icon-cell">${icon(r)}<b>${esc(r.name)}</b></span>` },
    { key: "effects", label: "Effect", cell: (r) => esc(r.effects.map((e) => `${e.label} +${e.value}${e.pct ? "%" : ""}`).join(", ")), value: (r) => r.effects[0]?.value ?? 0 },
    { key: "duration_min", label: "Lasts", num: true, cell: (r) => r.duration_min + " min" },
    { key: "price", label: "Market", num: true, cell: (r) => (r.price != null ? meso(r.price) : "—") },
    { key: "conflicts_with", label: "Cannot be used with", cell: (r) => esc(r.conflicts_with.join(", ") || "—"), value: (r) => r.conflicts_with.length },
    { key: "buy", label: "Shops", cell: (r) => `${r.buy.filter((b) => b.active).length} open / ${r.buy.length}`, value: (r) => r.buy.length },
    { key: "drops", label: "Drops", cell: (r) => `${r.drops.filter((d) => d.active).length} Classic / ${r.drops.length}`, value: (r) => r.drops.length },
  ], rows: buffs }), { sub: "Inactive shops (not open in this release, COT2) and drops (MSEA, not seen in Classic) are kept and marked, ready for when they open." });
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
  const [tree, items] = await Promise.all([get("/api/hub/tree"), get("/api/hub/items?limit=500&sort=name")]);
  const all = await Promise.all(["", "priced", "icon", "noicon", "card"].map((o) => get("/api/hub/items?limit=1&only=" + o)));
  const [n, priced, icons, noicons, cards] = all.map((x) => x.total);
  $("#view-health").innerHTML = tile("Data health", `<div class="kpis kpis--block">${[[n, "items"], [priced, "with a price"], [icons, "with an icon"], [noicons, "without an icon"], [cards, "with a meowdb card"]].map(([v, l]) => `<div class="kpi"><b>${fmt(v)}</b><small>${l}</small></div>`).join("")}</div>
    <h3 class="small">Items not sorted into a category yet</h3><p class="small muted">${fmt(tree.tops.flatMap((t) => t.subs).filter((s) => !s.name).reduce((a, s) => a + s.count, 0))} items have no sub category: run “Save item categories” in the extension (Tools menu) once.</p>`, { sub: "What the hub holds and what is still missing." });
}

// ---------- plumbing ----------
function switchView(v) {
  document.querySelectorAll(".hub-tabs .win-tab").forEach((b) => { const on = b.dataset.view === v; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); });
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("is-active", s.id === "view-" + v));
  if (v === "buffs") renderBuffs(); else if (v === "reference") renderReference(); else if (v === "health") renderHealth();
  try { history.replaceState(null, "", "#" + v); } catch { /* ignore */ }
}
async function main() {
  await initShell({ appId: "data-hub", liveInputs: true, defaultNav: "left", defaultShape: "soft", footer: { about: "Everything the MSClassic hub holds, read-only. Your data stays on your computer.", sources: [{ name: "cozy.markets", url: "https://cozy.markets/", used: "Items, prices, listings, sales" }, { name: "meowdb", url: "https://meowdb.com/msclassic", used: "Item cards, formulas, guides" }] } });
  document.querySelector(".hub-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) switchView(b.dataset.view); });
  status("Loading…");
  try { await loadTree(); await loadItems(); renderItems(); status(`${fmt(S.tree.total)} items in the hub.`); } catch (e) { status("The hub is off or too old: " + e.message); }
  const h = (location.hash || "").slice(1); if (["buffs", "reference", "health"].includes(h)) switchView(h);
}
main().catch((e) => { console.error(e); status("Error: " + e.message); });
