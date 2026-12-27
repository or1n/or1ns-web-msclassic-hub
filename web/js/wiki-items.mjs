// Wiki page: helpers, state and the item list (split from main.mjs).
import { initShell } from "/shared/js/shell.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { fmt, meso, ago } from "/shared/js/bento.mjs";
import { html, nothing, live, draw, fresh, sty } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { drawProgress } from "/shared/js/lazy-section.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { GAME_SOURCE } from "/shared/js/hub.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { cached } from "/shared/js/data-cache.mjs";
import { createSeq, NO_SUB } from "./web-logic.mjs";
import { fillGapButtons, gapBar, openItem } from "./wiki-item.mjs";
import { renderBuffs, renderCrafting, renderCrates, renderMarket, renderReference, renderShops } from "./wiki-lists.mjs";
import { renderHealth, renderSkills, renderUnavailable } from "./wiki-health.mjs";
import { renderQuestRewards } from "./wiki-quests.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
export const $ = (s, r = document) => r.querySelector(s);
export const HUB = "";   // the Wiki is served by the hub itself
export const get = async (path, cache = /** @type {RequestCache} */ ("no-store")) => { const r = await fetch(path, { cache }); if (!r.ok) { const rid = r.headers.get("X-Request-Id") || ""; throw Object.assign(new Error(`${path}: HTTP ${r.status}${rid ? ` (ref ${rid.slice(0, 8)})` : ""}`), { requestId: rid }); } return r.json(); };
/** STATIC game data (recipes, shops, icon list): the saved copy draws at once, the hub is asked again in the background (stale-while-revalidate, versioned key); the view redraws only when the new copy differs. Never for prices, listings or anything the user changes. */
const seen = new Map();
export function getStatic(path, redraw) {
  return cached("wiki:" + path, () => get(path, "default"), { version: "1", ttl: 60000, onFresh: (d) => { const j = JSON.stringify(d); if (j !== seen.get(path)) { seen.set(path, j); redraw?.(); } } })
    .then((d) => { if (!seen.has(path)) seen.set(path, JSON.stringify(d)); return d; });
}
export const status = (t) => { $("#status").textContent = t; };
export const icon = (i, cls = "") => itemIcon(i, { size: 32, cls });
export const named = (r, name = r.name) => html`<span class="icon-cell">${icon(r)}<b>${name}</b></span>`;
export const pill = (text, on) => html`<span class=${`pill ${on ? "pill--ok" : "pill--off"}`}>${text}</span>`;
export const advice = (r) => html`<span class=${`pill ${r.action === "buy" ? "pill--ok" : r.action === "sell" ? "pill--off" : ""}`} title=${`score ${r.score}/100`}>${r.action}</span>`;
export const empty = (t) => emptyState({ kind: "none", what: "data", hint: t });
export const failed = (e, message, hint, onRetry) => html`${errorBanner({ message, error: e, onRetry })}${empty(hint)}`;

const S = { open: new Set(["Equip"]), top: "Equip", sub: null, q: "", job: "", lvmin: "", lvmax: "", only: "", sort: "name", dir: "asc", offset: 0, limit: 100, rows: [], total: 0, tree: null };

// ---------- items ----------
async function loadTree() { S.tree = await get("/api/hub/tree"); }
const itemSeq = createSeq();
let loadingItems = false;
/** Reads a page of items. false = a newer request replaced this one, so there is nothing to draw. */
export async function loadItems(append = false) {
  const mine = itemSeq.next(); loadingItems = true;
  const q = new URLSearchParams({ top: S.top || "", sub: S.sub || "", q: S.q, job: S.job, lvmin: S.lvmin, lvmax: S.lvmax, only: S.only, sort: S.sort, dir: S.dir, limit: String(S.limit), offset: String(append ? S.offset : 0) });
  let j;
  try { j = await get("/api/hub/items?" + q); } catch (e) { if (!itemSeq.current(mine)) return false; loadingItems = false; throw e; }
  if (!itemSeq.current(mine)) return false;
  loadingItems = false;
  S.rows = append ? S.rows.concat(j.items) : j.items; S.total = j.total; S.offset = S.rows.length;
  return true;
}
/** Runs a change of the list and draws it; a failure is shown above the table with a retry. */
async function reload(redraw, append = false) {
  draw(nothing, $("#items-error"));
  try { if (await loadItems(append)) redraw(); }
  catch (e) { draw(errorBanner({ message: "Could not read the items", error: e, onRetry: () => reload(redraw, append) }), $("#items-error")); }
}
const subLabel = () => (S.sub === NO_SUB ? "(not sorted yet)" : S.sub);
const JOBS = [["", "All classes"], ["Warrior", "Warrior"], ["Mage", "Mage"], ["Bowman", "Bowman"], ["Thief", "Thief"], ["Any", "Any class (no requirement)"]];   // as the hub's item rows name them; Pirate is not out yet
const ONLY = [["", "All"], ["priced", "With a price"], ["icon", "With an icon"], ["noicon", "Without an icon"], ["card", "With a drop table"], ["untraded", "No market price (nothing listed or sold)"]];
function renderItems() {
  const host = $("#view-items");
  const tree = S.tree.tops.map((t) => html`<button class=${`cat-top${S.top === t.name && !S.sub ? " is-on" : ""}`} data-top=${t.name} aria-expanded=${String(S.open.has(t.name))}><span class=${`cat-chev${S.open.has(t.name) ? " is-open" : ""}`} aria-hidden="true"></span>${t.name}<span class="cat-count">${fmt(t.count)}</span></button>${S.open.has(t.name) ? t.subs.map((s) => html`<button class=${`cat-sub${S.sub === (s.name ?? NO_SUB) && S.top === t.name ? " is-on" : ""}`} data-top=${t.name} data-sub=${s.name ?? NO_SUB}>${s.name || "(not sorted yet)"}<span class="cat-count">${fmt(s.count)}</span></button>`) : nothing}`);
  // ONE section (one header) for the whole Items tab: the categories and the list with its filters are its two columns
  fresh(tile(`Items · ${S.top || "All"}${S.sub ? " · " + subLabel() : ""}`, html`<div class="hub-grid">
    <div class="cat-col"><h3 class="small muted">Categories</h3><div class="cat-tree" id="tree">${tree}</div></div>
    <div class="detail">
      <div class="filters">
        <label class="field"><span class="field__label">Search</span><input id="f-q" type="search" placeholder="name…" .value=${live(S.q)}></label>
        <label class="field"><span class="field__label">Class</span><select id="f-job">${JOBS.map(([v, l]) => html`<option value=${v} ?selected=${S.job === v}>${l}</option>`)}</select></label>
        <label class="field"><span class="field__label">Level from</span><input id="f-lv1" type="number" min="0" max="250" .value=${live(S.lvmin)} placeholder="any"></label>
        <label class="field"><span class="field__label">to</span><input id="f-lv2" type="number" min="0" max="250" .value=${live(S.lvmax)} placeholder="any"></label>
        <label class="field"><span class="field__label">Show</span><select id="f-only">${ONLY.map(([v, l]) => html`<option value=${v} ?selected=${S.only === v}>${l}</option>`)}</select></label>
      </div><div id="items-error"></div><div id="items-table"></div><div class="more-row" id="more"></div>
      <div id="item-detail"></div>
    </div></div>`, { sub: html`<span id="items-match">${fmt(S.total)} items match</span> · ${fmt(S.tree.total)} items in all` }), host);
  drawTable(); enhanceInputs(host);
  $("#tree").addEventListener("click", async (e) => { const t = /** @type {any} */ (e.target).closest("[data-top]"); if (!t) return; const top = t.dataset.top; if (t.dataset.sub !== undefined) { S.top = top; S.sub = t.dataset.sub || null; } else if (S.top === top && !S.sub) { S.open.has(top) ? S.open.delete(top) : S.open.add(top); renderItems(); return; } else { S.top = top; S.sub = null; S.open.add(top); } await reload(renderItems); });
  const apply = async () => { S.q = $("#f-q").value; S.job = $("#f-job").value; S.lvmin = $("#f-lv1").value; S.lvmax = $("#f-lv2").value; S.only = $("#f-only").value; await reload(() => { drawTable(); $("#items-match").textContent = `${fmt(S.total)} items match`; }); };
  let t = null; host.querySelector(".filters").addEventListener("input", () => { clearTimeout(t); t = setTimeout(apply, 250); }); host.querySelector(".filters").addEventListener("change", apply);
  // the table: sorted by the hub (every page of results), not in the page; a row opens the item (click or Enter)
  const box = $("#items-table");
  box.dataset.sortBound = "1";
  box.addEventListener("click", async (e) => {
    const b = /** @type {any} */ (e.target).closest("th .tt-sort");
    if (b) { const k = b.dataset.sort; S.dir = S.sort === k && S.dir === "asc" ? "desc" : "asc"; S.sort = k; await reload(drawTable); return; }
    const tr = /** @type {any} */ (e.target).closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id));
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = /** @type {any} */ (e.target).closest("tr.row-click"); if (tr) openItem(Number(tr.dataset.id)); } });
  $("#more").addEventListener("click", async (e) => {
    const b = /** @type {any} */ (e.target).closest("#more-btn"); if (!b || loadingItems) return;
    b.disabled = true; await reload(drawTable, true); b.disabled = false;
  });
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
  ["price", "Usual price", (r) => r.usual != null || !!r.untraded, () => true],
  ["npc", "NPC price", (r) => r.npc_price != null, () => true],
  ["listings", "Listings", (r) => r.listings != null, () => true],
  ["card", "Drop table (meowdb)", (r) => !!r.has_card, () => true],
  ["history", "History", (r) => !!r.has_history, () => true],
];
const ITEM_COLS = [
  { key: "name", label: "Item", cell: (r) => named(r) },
  { key: "sub", label: "Type", cell: (r) => [r.group, r.sub].filter(Boolean).join(" · ") || "—" },
  { key: "level", label: "Lv", num: true, cell: (r) => r.level ?? "—" }, { key: "job", label: "Class", cell: (r) => r.job || "—" },
  { key: "game_id", label: "Game id", num: true, cell: (r) => r.game_id ?? "—" },
  { key: "usual", label: "Usual price", num: true, cell: (r) => (r.usual != null ? meso(r.usual) : r.untraded ? html`<span class="muted small" title="Nothing listed and nothing ever sold at the last read">no market price</span>` : "—") },
  { key: "npc_price", label: "NPC", num: true, cell: (r) => (r.npc_price != null ? meso(r.npc_price) : "—") },
  { key: "listings", label: "Listed", num: true, cell: (r) => r.listings ?? "—" },
  { key: "last_scanned", label: "Scanned", cell: (r) => (r.last_scanned ? ago(r.last_scanned) : "—") },
  { key: "has_card", label: "Data",cell: (r) => html`${r.has_card ? html`<span class="pill pill--ok" title="drop table read from meowdb">drops</span> ` : nothing}${r.has_history ? html`<span class="pill pill--ok" title="market history">history</span>` : nothing}`, value: (r) => (r.has_card ? 1 : 0) + (r.has_history ? 1 : 0) },
];
export function drawTable() {
  const rowsNow = S.rows || [], n = rowsNow.length;
  // counts for the whole (sub)category come from the hub (filled in by fillGapButtons), not from the 100 rows loaded so far
  const chips = PARAMS.map(([key, label]) => html`<span class="scan-chip" data-field=${key}><small>${label}</small><b>…</b><span class="scan-bar"><i ${sty("width:0%")}></i></span><small></small></span>`);
  const panel = n ? html`<div class="scan-panel" role="status"><div class="scan-panel__head"><b>${S.top || "All items"}${S.sub ? " · " + subLabel() : ""}</b> <span class="muted small">${fmt(n)} of ${fmt(S.total)} items</span></div><div class="scan-panel__params">${chips}</div>${gapBar({ top: S.top || null, sub: S.sub || null })}</div>` : nothing;
  // columns that do not hold for anything shown (a potion has no level or class) are left out
  const holds = (key) => !PARAMS.find((p) => p[0] === key) || rowsNow.some(PARAMS.find((p) => p[0] === key)[3]);
  const shown = ITEM_COLS.filter((c) => !({ level: "level", job: "job" })[c.key] || holds(c.key));
  const sort = { key: S.sort, dir: S.dir === "asc" ? 1 : -1 };
  draw(html`${panel}${tableView({ columns: shown, rows: S.rows, sort: null, filters: false, empty: "No item matches these filters.", rowKey: (r) => r.id, rowId: (r) => r.id })}`, $("#items-table"));
  // the hub sorted the rows: the header shows that order
  for (const th of $("#items-table").querySelectorAll("th")) { const k = th.querySelector(".tt-sort")?.dataset.sort; if (k === sort.key) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending"); else th.removeAttribute("aria-sort"); }
  if (n) fillGapButtons($("#items-table"));
  draw(S.rows.length < S.total ? html`<button class="btn" id="more-btn">Show more (${fmt(S.total - S.rows.length)} left)</button>` : nothing, $("#more"));
}

// ---------- plumbing ----------
const VIEWS = { skills: renderSkills, buffs: renderBuffs, crates: renderCrates, market: renderMarket, crafting: renderCrafting, shops: renderShops, reference: renderReference, health: renderHealth, unavailable: renderUnavailable, questrewards: renderQuestRewards };
/** Opens a tab. Until the view has drawn: a progress line with what is read, "n of N", the percent and the time left (real counts from readSteps, not a timer); the error with Try again when a read fails.
 *  A tab that already shows content is not blanked: it is redrawn in place. The view gets { progress } and reports its own reads. */
export function runView(v) {
  const fn = VIEWS[v], host = $("#view-" + v); if (!fn || !host) return;
  const s = { status: /** @type {"loading" | "error"} */ ("loading"), fraction: 0.03, label: "Asking the hub for " + v + "…", startedAt: Date.now(), error: "" };
  let done = false;
  const blank = () => host.children.length <= 1 && (host.firstElementChild?.classList.contains("ui-progress") || !host.firstElementChild);
  const line = () => { if (!done && blank()) drawProgress(host, s, Date.now(), () => runView(v)); };
  const progress = (f, label) => { s.fraction = Math.max(s.fraction, Math.min(0.98, f)); if (label) s.label = label; line(); };
  line(); const tick = setInterval(line, 250);
  Promise.resolve().then(() => fn({ progress })).catch((e) => draw(failed(e, "Could not read " + v, "Start the hub, then try again.", () => runView(v)), host)).finally(() => { done = true; clearInterval(tick); });
}
export const redrawView = (v) => { if (document.querySelector("#view-" + v + ".is-active")) runView(v); };
export function switchView(v) {
  drawWikiNav(document.querySelector(".hub-tabs"), v, switchView);
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("is-active", s.id === "view-" + v));
  runView(v);
  try { history.replaceState(null, "", "#" + v); } catch { /* ignore */ }
}
// "Get missing data" on a scan panel: fetches what that panel is missing, or says where it comes from.
document.addEventListener("click", async (e) => {
  const b = /** @type {any} */ (e.target).closest("[data-missing]"); if (!b) return;
  const kind = b.dataset.missing, head = b.closest(".scan-panel__head");
  const say = (t) => { const x = head?.querySelector(".muted"); if (x) x.textContent = t; };
  say(kind === "skills" ? "Skills come from meowdb: open the meowdb skills page in Chrome with the extension and press Capture." : "These come from the Data page's scans: open Data and use its scan buttons.");
});

export async function main() {
  await initShell({ appId: "wiki", liveInputs: true, defaultNav: "left", defaultShape: "soft", footer: { about: "Everything the MSClassic hub holds, read-only. Your data stays on your computer.", sources: [{ name: "cozy.markets", url: "https://cozy.markets/", used: "Items, prices, listings, sales" }, { name: "meowdb", url: "https://meowdb.com/msclassic", used: "Item cards, formulas, guides, player-gathered drops" }, GAME_SOURCE] } });
  drawWikiNav(document.querySelector(".hub-tabs"), "items", switchView);
  status("Loading…");
  // the first screen needs only the category tree and the first page of items; everything else loads when its tab opens
  const load = startLoad({ label: "Loading the wiki" });
  try {
    let n = 0; const tick = (what) => (v) => { n++; load.step(`Loading ${what} (${n} of 2)`, n, 2); return v; };
    load.step("Loading categories (0 of 2)", 0, 2);
    await Promise.all([loadTree().then(tick("categories")), loadItems().then(tick("items"))]);
    renderItems(); load.done(); status(`${fmt(S.tree.total)} items in the hub.`);
  } catch (e) { load.fail(e); status("The hub is off or too old: " + e.message); draw(failed(e, "The hub is off or too old", "Start the hub, then try again.", () => location.reload()), $("#view-items")); }
  const h = (location.hash || "").slice(1); if (Object.keys(VIEWS).includes(h)) switchView(h);
}
