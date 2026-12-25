// D6: one page per item id (/wiki/item.html?id=<hub id> or ?name=<exact name>). The hub answers /api/item-page/<id> with finished rows:
// stats, drop sources, daily price history, deals and the identity layer (C4: which source gave which field). Sources, history and deals are paged.
import { startLoad } from "/shared/js/loader.mjs";
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { tileView } from "/shared/js/parts.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { itemLink } from "/shared/js/item-link.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { COLORS, renderSeriesChart } from "/shared/js/chart.mjs";
import { html, fresh, nothing } from "/shared/js/view.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
const $ = (s, r = document) => r.querySelector(s);
const num = (v) => (v == null ? "—" : Number(v).toLocaleString());
const PAGE = { sources: 25, history: 60, deals: 20 };
/** @type {any} */ let P = null;
/** @type {any} */ let CRAFT = null;
const acc = { sources: [], history: [], deals: [] };

const SRC_COLS = [{ key: "kind", label: "Kind" }, { key: "name", label: "Name" }, { key: "level", label: "Lv", num: true, cell: (r) => num(r.level) },
  { key: "maps", label: "Maps", cell: (r) => (r.maps || []).map((m) => m.name).join(", ") || "—", value: (r) => (r.maps || []).length }, { key: "score", label: "Score", num: true, cell: (r) => num(r.score) }];
const HIST_COLS = [{ key: "day", label: "Day" }, { key: "usual", label: "Usual", num: true, cell: (r) => num(r.usual) }, { key: "sold_median", label: "Sold median", num: true, cell: (r) => num(r.sold_median) },
  { key: "listed_median", label: "Listed median", num: true, cell: (r) => num(r.listed_median) }, { key: "low", label: "Low", num: true, cell: (r) => num(r.low) },
  { key: "sales", label: "Sales", num: true, cell: (r) => num(r.sales) }, { key: "volume", label: "Volume", num: true, cell: (r) => num(r.volume) }, { key: "listings", label: "Listings", num: true, cell: (r) => num(r.listings) }];
const DEAL_COLS = [{ key: "day", label: "Day" }, { key: "price", label: "Price", num: true, cell: (r) => num(r.price) }, { key: "usual", label: "Usual", num: true, cell: (r) => num(r.usual) },
  { key: "pct_below", label: "% below", num: true, cell: (r) => (r.pct_below == null ? "—" : r.pct_below.toFixed(1)) }, { key: "where", label: "Where", cell: (r) => (r.channel != null ? "Ch " + r.channel : "—") + (r.room != null ? " · Room " + r.room : ""), value: (r) => r.channel ?? 0 },
  { key: "tags", label: "Tags", cell: (r) => (r.tags || []).join(", ") || "—", value: (r) => (r.tags || []).length }];
const STAT_COLS = [{ key: "stat", label: "Stat" }, { key: "value", label: "Value" }, { key: "source", label: "Source" }];
const LINEAGE_COLS = [{ key: "field", label: "Field" }, { key: "source", label: "Comes from" }, { key: "detail", label: "How" }];
const ID_COLS = [{ key: "source", label: "Site" }, { key: "source_id", label: "Their id" }, { key: "name", label: "Their name" }, { key: "how", label: "Matched by" }];

function more(kind) {
  const total = P[kind].total, have = acc[kind].length;
  return have < total ? html`<p><button class="btn btn--sm" type="button" data-more=${kind}>Show ${Math.min(PAGE[kind], total - have)} more (${have} of ${total})</button></p>` : html`<p class="small muted">${have} of ${total}</p>`;
}
function reqText(g) {
  const r = g?.req || {};
  return [r.level ? "level " + r.level : "", ...["str", "dex", "int", "luk", "fame"].filter((k) => r[k]).map((k) => k.toUpperCase() + " " + r[k]), (r.jobs || []).join(" / ")].filter(Boolean).join(" · ") || "—";
}
const ingList = (r) => html`${(r.ingredients || []).map((i, k) => html`${k ? ", " : ""}${i.qty}× ${itemIcon({ icon_url: i.icon_url, name: i.name }, { size: 20 })} ${itemLink({ name: i.name })}`)}`;
const RCOLS = (who) => [{ key: "name", label: who === "makes" ? "Recipe" : "Makes", cell: (r) => html`${itemIcon({ icon_url: r.icon_url, name: r.name }, { size: 24 })} ${itemLink({ name: r.name })}`, value: (r) => r.name }, { key: "discipline", label: "Discipline" }, { key: "level", label: "Lv", num: true, cell: (r) => num(r.level) },
  { key: "ing", label: "Needs", cell: ingList, value: (r) => (r.ingredients || []).length }, { key: "cost", label: "Cost", num: true, cell: (r) => num(r.cost) }];
const SCOLS = [{ key: "shop", label: "Shop" }, { key: "town", label: "Town" }, { key: "price", label: "Price", num: true, cell: (r) => num(r.price) }];
function craftingTile() {
  if (!CRAFT) return nothing;
  const { makes, uses, sold } = CRAFT;
  if (!makes.length && !uses.length && !sold.length) return tileView("Crafting and shops", html`<p class="empty">No crafting recipe or NPC shop mentions this item.</p>`, { sub: "Recipes that make it, recipes that use it, shops that sell it." });
  return tileView("Crafting and shops", html`
    ${makes.length ? html`<h3 class="small">Made by</h3>${tableView({ columns: RCOLS("makes"), rows: makes, filters: false })}` : nothing}
    ${uses.length ? html`<h3 class="small">Used in</h3>${tableView({ columns: RCOLS("uses"), rows: uses, filters: false })}` : nothing}
    ${sold.length ? html`<h3 class="small">Sold by NPC shops</h3>${tableView({ columns: SCOLS, rows: sold, filters: false })}` : nothing}`, { sub: "Recipes that make it, recipes that use it, shops that sell it. More: Wiki data." });
}
function draw0() {
  const { item, game, identity, stats, stock } = P;
  const hist = [...acc.history].reverse();
  const series = [{ key: "usual", name: "Usual price", color: COLORS[0], points: hist.filter((d) => d.usual != null).map((d) => ({ t: Date.parse(d.day + "T12:00:00Z"), y: d.usual, note: num(d.sales) + " sales" })) }];
  fresh(html`
    ${tileView(item.name, html`<div class="detail-head">${itemIcon(item, { size: 48, frame: true, grade: game?.cash ? 2 : undefined, eager: true })}
      <dl class="kv">
        <dt>Where</dt><dd>${[item.category, ...item.place].filter(Boolean).join(" › ") || "—"}</dd>
        <dt>Ids</dt><dd>hub ${item.id}${item.game_id ? " · game " + item.game_id : ""}${identity ? " · " + identity.state : ""}</dd>
        <dt>Level / class</dt><dd>${item.level ?? "—"} / ${item.job ?? "—"}</dd>
        <dt>Requires</dt><dd>${reqText(game)}</dd>
        <dt>Prices</dt><dd>usual ${num(item.usual)} · lowest ${num(item.lowest)}${game?.price != null ? " · NPC " + num(game.price) : ""}</dd>
        <dt>Slots / gender</dt><dd>${game?.slots ?? "—"} / ${game?.gender ?? "any"}</dd>
      </dl></div>${game?.description ? html`<div class="ms-panel small">${game.description}</div>` : nothing}
      <p class="small"><a href=${"/wiki/#items"}>Wiki items</a> · <a href=${"/api/item-page/" + item.id}>JSON</a></p>`, { sub: "Every field names its source below." })}
    ${tileView("Stats from every source", stats.length ? tableView({ columns: STAT_COLS, rows: stats, filters: false }) : html`<p class="empty">No stats read yet for this item.</p>`)}
    ${craftingTile()}
    ${P.quests?.length ? tileView("Quests", tableView({ columns: [{ key: "quest", label: "Quest", cell: (r) => html`<a href=${"/wiki/game.html#quests/" + r.quest_id}>${r.quest}</a>` }, { key: "phase", label: "Given", cell: (r) => (r.phase === "start" ? "when you accept" : "on completion") }, { key: "count", label: "Count", num: true }], rows: P.quests, filters: false }), { sub: "Quests that hand you this item (game files)." }) : nothing}
    ${tileView("Where it comes from", acc.sources.length ? html`${tableView({ columns: SRC_COLS, rows: acc.sources, filters: false })}${more("sources")}` : html`<p class="empty">No drop sources captured yet. Open this item on cozy.markets with the extension and they appear here.</p>`, { sub: "Monsters, crates, NPC shops and quests (cozy.markets item page)." })}
    ${tileView("Price history", acc.history.length ? html`<div id="ih-chart"></div>${tableView({ columns: HIST_COLS, rows: acc.history, filters: false })}${more("history")}` : html`<p class="empty">No daily history captured yet.</p>`, { sub: "One row per day, newest first (cozy.markets)." })}
    ${tileView("Deals", acc.deals.length ? html`${tableView({ columns: DEAL_COLS, rows: acc.deals, filters: false })}${more("deals")}` : html`<p class="empty">No deals seen for this item.</p>`, { sub: "Prices under the usual price; the seller is never stored." })}
    ${stock.length ? tileView("Shop stock seen", tableView({ columns: [{ key: "day", label: "Day" }, { key: "qty", label: "Qty", num: true }, { key: "price", label: "Price", num: true, cell: (r) => num(r.price) }, { key: "fm", label: "FM", num: true, cell: (r) => num(r.fm) }, { key: "channel", label: "Ch", num: true }, { key: "room", label: "Room", num: true }], rows: stock, filters: false })) : nothing}
    ${identity ? tileView("Identity and lineage", html`<p class="small">Game id ${identity.canon_id ?? "none"} (${identity.state}${identity.how ? ", " + identity.how : ""}${identity.reason ? ": " + identity.reason : ""}).</p>
      ${identity.sources.length ? tableView({ columns: ID_COLS, rows: identity.sources, filters: false }) : nothing}
      ${identity.lineage.length ? tableView({ columns: LINEAGE_COLS, rows: identity.lineage, filters: false }) : html`<p class="small muted">No field lineage recorded.</p>`}`, { sub: "Which source gave which field (ROADMAP C4)." }) : nothing}`, $("#page"));
  if (acc.history.length) renderSeriesChart($("#ih-chart"), series, { digits: 0, empty: "No history yet." });
}

async function load(id) {
  P = await hub(`/api/item-page/${id}?sources_limit=${PAGE.sources}&history_limit=${PAGE.history}&deals_limit=${PAGE.deals}`, { ttl: 0 });
  for (const k of Object.keys(acc)) acc[k] = [...P[k].rows];
  try { CRAFT = await hub(`/api/wiki/item-crafting?id=${id}`, { ttl: 0 }); } catch { CRAFT = null; }   // an older hub has no such route: the section stays out
  document.title = `${P.item.name}: MSClassic Hub`;
  draw0();
  $("#status").textContent = `${P.item.name}: ${P.sources.total} sources, ${P.history.total} history days, ${P.deals.total} deals`;
}
async function loadMore(kind) {
  const r = await hub(`/api/item-page/${P.item.id}?${kind}_limit=${PAGE[kind]}&${kind}_offset=${acc[kind].length}`, { ttl: 0 });
  acc[kind].push(...r[kind].rows); P[kind].total = r[kind].total; draw0();
}

async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "One page per item: stats, drop sources, price history, deals and which source gave which field.",
    sources: [{ name: "cozy.markets, meowdb, the MapleStory Classic client (Nexon)", url: "/wiki/game.html#credit", used: "Prices, drops and game data; the art is by Nexon." }] } });
  const q = new URLSearchParams(location.search);
  const l = startLoad({ label: "Loading the item" }); l.step("Finding the item (1 of 2)", 0, 2);
  try {
    let id = Number(q.get("id"));
    if (!Number.isSafeInteger(id) || id < 1) {
      const name = q.get("name") || "";
      id = (await hub("/api/item-page/find?name=" + encodeURIComponent(name), { ttl: 0 })).id;
    }
    l.step("Reading its page (2 of 2)", 1, 2);
    await load(id); l.done();
  } catch (e) { l.fail(e); fresh(errorBanner({ message: "This item is not in the hub", error: e, onRetry: () => location.reload() }), $("#page")); }
  document.addEventListener("click", (e) => { const b = /** @type {any} */ (e.target).closest("[data-more]"); if (b) { b.disabled = true; loadMore(b.dataset.more).catch((err) => { b.disabled = false; $("#status").textContent = err.message; }); } });
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
