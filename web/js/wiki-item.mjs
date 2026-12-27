// Wiki page: gaps and one item (split from main.mjs).
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { fmt, meso, ago, nxPer1k } from "/shared/js/bento.mjs";
import { html, nothing, draw, fresh } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { listingInfoView } from "/shared/js/listing-info.mjs";
import { getNewData } from "/shared/js/hub.mjs";
import { loadInto } from "/shared/js/lazy-section.mjs";
import { dataCache } from "/shared/js/data-cache.mjs";
import { patchHistory, patchHistoryView } from "./patch-history.mjs";
import { mountVariantPanel } from "/shared/js/variant-panel.mjs";
import { createSeq, failedCount } from "./web-logic.mjs";
import { $, HUB, advice,drawTable, empty, get, icon, loadItems, pill, switchView } from "./wiki-items.mjs";

// ---------- per (sub)category: get icons, prices, price history and parameters for exactly what is on screen ----------
// One bar of buttons for any table. `scope` is { top, sub } for a category, or { ids } / { names } for exactly the rows shown.
export function gapBar(scope) {
  return html`<div class="scan-actions cluster" data-gaps data-scope=${JSON.stringify(scope)}>
      <button class="btn btn--sm" type="button" data-gap="price" title="Current prices from cozy.markets, through the extension">Get price</button>
      <button class="btn btn--sm" type="button" data-gap="history" title="Price history from cozy.markets, through the extension">Get price history</button>
      <button class="btn btn--sm" type="button" data-gap="card" title="Drops and drop chances from meowdb item cards (everything else comes from the game files)">Get parameters</button>
      <span class="small muted" data-gap-msg role="status"></span></div>`;
}
/** Fills the bars inside `root`, or else those of the open tab. A bar already filled for its scope is left alone unless `force` (the data changed). */
export async function fillGapButtons(root = null, force = false) {
  const label = { price: "Get price", history: "Get price history", card: "Get drop table" };
  for (const bar of (root || document).querySelectorAll("[data-gaps]")) {
    const view = bar.closest(".view"), scope = /** @type {any} */ (bar).dataset.scope;
    if ((view && !view.classList.contains("is-active")) || (!force && /** @type {any} */ (bar)._scope === scope)) continue;
    /** @type {any} */ (bar)._scope = scope;
    let got; try { const r = await fetch(HUB + "/api/hub/gaps", { method: "POST", headers: { "Content-Type": "application/json" }, body: scope }); if (!r.ok) throw new Error("HTTP " + r.status); got = await r.json(); }
    catch { /** @type {any} */ (bar)._scope = null; continue; }
    if (/** @type {any} */ (bar).dataset.scope !== scope) continue;   // the bar shows another scope now
    /** @type {any} */ (bar)._gaps = got;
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
      /** @type {any} */ (b).title = `${fmt(g.have)} of ${fmt(g.total)} items have it${g.ids.length ? `; ${fmt(g.ids.length)} to fetch` : ""}${g.untraded ? `; ${fmt(g.untraded)} of those have no market price (nothing listed or sold)` : ""}${g.skip ? `; ${fmt(g.skip)} cannot have it (not sold or no source)` : ""}`;
      /** @type {any} */ (b).disabled = !g.ids.length;
      if (g.no_id) /** @type {any} */ (b).title += ` · ${g.no_id} of the missing items have no meowdb id yet`;
    });
  }
}
async function runGap(kind, say, GAPS) {
  const g = GAPS?.[kind]; if (!g?.ids.length) return say("Nothing to fetch here.");
  let summary = "";
  {
    // one job with every missing item: the extension paces it and shows "n of N"; splitting it made only the first part run
    const job = { price: ["items-scan", "ids"], history: ["cozy-history", "ids"], card: ["card-scan", "meowdb_ids"] }[kind];
    const r = await getNewData({ kind: job[0], params: { [job[1]]: g.ids } }, { onProgress: (t) => say(t) });
    const res = r?.result || r || {};
    const failed = failedCount(res);
    summary = `Done: ${fmt(res.count ?? 0)} of ${fmt(g.ids.length)} saved${failed ? `, ${fmt(failed)} failed (try again later)` : ""}.`;
  }
  say(summary + " Updating…");
  await dataCache().clear();   // the saved copies of the static lists are out of date now
  await fillGapButtons(null, true);
  say(summary);
  const v = document.querySelector(".view.is-active")?.id?.replace("view-", "");
  if (v === "items") { if (await loadItems()) drawTable(); } else if (v) switchView(v);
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
  return html`<h3 class="small">From the game client</h3><div class="detail-head">${itemIcon(g, { size: 32 })}<dl class="kv">
      <dt>Game id</dt><dd>${g.game_id}${g.kind ? " · " + g.kind : ""}${g.slot ? " · " + g.slot : ""}${g.cash ? " · cash" : ""}</dd>
      <dt>Requires</dt><dd>${reqText || "—"}</dd>
      <dt>Upgrade slots</dt><dd>${g.slots ?? "—"}</dd><dt>Gender</dt><dd>${g.gender ?? "any"}</dd>
      ${g.price != null ? html`<dt>NPC sells for</dt><dd>${meso(g.price)}</dd>` : nothing}
    </dl></div>${g.description ? html`<p class="small">${g.description}</p>` : nothing}
    ${ranges.length ? html`<p class="small muted">Stat range of a clean copy: base ± (floor(base / 10) + 1), never below 0.</p>${tableView({ columns: RANGE_COLS, rows: ranges, filters: false })}` : nothing}`;
}
const opened = createSeq();
let loader = null;
export function openItem(id) {
  const box = $("#item-detail"); box.scrollIntoView({ behavior: "smooth", block: "start" });
  opened.next(); loader?.destroy();   // a slower earlier item must not replace this one
  // progress line (what, percent, time left) while the item is read; a failure shows the error with Try again
  return loader = loadInto(box, { label: "Reading the item", load: async ({ progress }) => { progress(0.1, "Reading the item from the hub"); const d = await get("/api/hub/item/" + id); progress(0.9, "Drawing the item"); return d; }, render: (d, el) => drawItem(id, d, el) });
}
function drawItem(id, d, box) {
  const it = d.item, card = d.card;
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
      <div class="cluster"><button class="btn btn--sm" id="d-data" type="button" title="Open this item on cozy.markets with the Chrome extension and read its prices, listings and history">Get data with the extension</button><span class="small muted" id="d-msg" role="status"></span></div>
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
  const mine = opened.next();
  itemExtras(it).then((t) => { const x = $(".d-extras", box); if (t && x && opened.current(mine)) draw(t, x); });
  if (it.top === "Equip") { const sl = String(it.sub || "").toLowerCase().replace(/s$/, ""); mountVariantPanel($("#d-variants"), { itemId: id, slot: { glove: "gloves", shoe: "shoes", earring: "earring" }[sl] || sl || null }); }
  $("#d-data")?.addEventListener("click", async () => { $("#d-msg").textContent = "The extension opens the page and reads it…"; try { await getNewData({ kind: "items-scan", params: { ids: [id] } }, { onProgress: (t) => { if (opened.current(mine)) $("#d-msg").textContent = t; } }); if (opened.current(mine)) openItem(id); } catch (e) { if (opened.current(mine)) $("#d-msg").textContent = e.message; } });
}

// What the market pages know of one item: Cash Shop insight (worn, sold ever, NX rate, forecast, advice), or the scrolls seen used on it.
async function itemExtras(it) {   // nothing is kept between items: these hold prices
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
    const ci = await get("/api/cash-insights").catch(() => null);
    const r = ci?.items.find((x) => x.cozy_id === it.id || k(x.name) === k(it.name)); if (!r) return nothing;
    const v = (x) => (x == null ? "—" : fmt(x));
    return html`<h3 class="small">Cash Shop insight</h3><dl class="kv"><dt>Worn</dt><dd>${v(r.worn)} all time · ${v(r.worn_7d)} in 7 days${r.worn_rank ? " · rank " + r.worn_rank : ""}</dd>
      <dt>Sold ever</dt><dd>${v(r.sold_total)} (meso.watch ${v(r.sold_sources.meso_watch)}, cozy ${v(r.sold_sources.cozy)}) · listed ever ${v(r.listed_total)}</dd>
      <dt>Volume</dt><dd>${r.volume ? meso(r.volume) : "—"}</dd>
      ${r.nx_rate ? html`<dt>NX rate</dt><dd>${nxPer1k(r.nx_rate)} (${r.nx_deal || ""}; the market is ${nxPer1k(ci.nx_rate)})</dd>` : nothing}
      <dt>In 30 days</dt><dd>${r.predict_30d ? meso(r.predict_30d) + ` (${r.predict_pct > 0 ? "+" : ""}${r.predict_pct}%)` : "—"}</dd>
      <dt>Advice</dt><dd>${advice(r)} score ${r.score}/100${r.held ? ` · you hold ${r.held.qty}` : ""}</dd></dl>`;
  }
  const su = await get("/api/scroll-usage").catch(() => null);
  const u = su?.items.find((x) => x.item_id === it.id); if (!u) return nothing;
  const sc = Object.entries(u.scrolls).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ×${c}`).join(", ");
  return html`<h3 class="small">Scrolls seen used</h3><p class="small">${u.sales} sold copies: ${u.avg_used} of ${u.base_slots} slots used on average, ${Math.round(u.clean_share * 100)}% clean.${sc ? " Likely scrolls: " + sc + "." : ""}</p>`;
}
