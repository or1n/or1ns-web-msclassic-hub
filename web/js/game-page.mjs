// Wiki game page: monsters, NPCs, quests, skills, maps and scrolls as the game client holds them (hub /api/game/*), the nameless
// items and sprites (Showcase) and the "Game data" credit block from game_meta. Drawn with lit-html; no cell is parsed as HTML.
import { startLoad } from "/shared/js/loader.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub, GAME_CREDIT, GAME_SOURCE } from "/shared/js/hub.mjs";
import { createSeq } from "./web-logic.mjs";
import { tileView } from "/shared/js/parts.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { mountPatchHistory } from "./patch-history.mjs";
import { html, svg, render, fresh, nothing } from "/shared/js/view.mjs";
import { drawProgress } from "/shared/js/lazy-section.mjs";
import { cached } from "/shared/js/data-cache.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
const $ = (s, r = document) => r.querySelector(s);
const yes = (v) => (v ? "yes" : "");
const num = (v) => (v == null ? "" : Number(v).toLocaleString());
const icon = (r) => itemIcon(r, { size: 28 });
const JOBS = { 0: "Beginner", 100: "Warrior", 110: "Fighter", 120: "Page", 130: "Spearman", 200: "Magician", 210: "F/P Wizard", 220: "I/L Wizard", 230: "Cleric",
  300: "Bowman", 310: "Hunter", 320: "Crossbowman", 400: "Thief", 410: "Assassin", 420: "Bandit", 500: "Pirate", 510: "Brawler", 520: "Gunslinger" };

/** Every table: its title, the hub route, the columns, and a line under the title. Skills stop at 2nd job: the client holds no more. */
const PARTS = {
  monsters: { title: "Monsters", api: "mobs", sub: "Every monster in the client with its level, HP, MP and EXP. Drops are not in the client: see the item pages (player-gathered).", cols: [
    { key: "icon", label: "", value: () => 0, cell: (r) => (r.icon ? icon(r) : "") },
    { key: "name", label: "Monster" }, { key: "level", label: "Level", num: true }, { key: "hp", label: "HP", num: true, cell: (r) => num(r.hp) }, { key: "mp", label: "MP", num: true, cell: (r) => num(r.mp) },
    { key: "exp", label: "EXP", num: true, cell: (r) => num(r.exp) }, { key: "boss", label: "Boss", cell: (r) => yes(r.boss) }, { key: "undead", label: "Undead", cell: (r) => yes(r.undead) }, { key: "maps", label: "Maps", num: true }] },
  npcs: { title: "NPCs", api: "npcs", sub: "Every NPC in the client and how many maps it stands on.", cols: [
    { key: "icon", label: "", value: () => 0, cell: (r) => (r.icon ? icon(r) : "") },
    { key: "name", label: "NPC" }, { key: "func", label: "Role" }, { key: "maps", label: "Maps", num: true }, { key: "id", label: "Id", num: true }] },
  quests: { title: "Quests", api: "quests", sub: "Every quest in the client with its start and end NPC and the lowest level.", cols: [
    { key: "name", label: "Quest" }, { key: "parent", label: "Group" }, { key: "min_level", label: "Min level", num: true }, { key: "start_npc", label: "Start NPC" }, { key: "end_npc", label: "End NPC" }, { key: "id", label: "Id", num: true }] },
  "game-skills": { title: "Skills", api: "skills", sub: "Every skill the client has, by job, up to 2nd job.", cols: [
    { key: "icon", label: "", value: () => 0, cell: (r) => (r.icon ? icon(r) : "") },
    { key: "name", label: "Skill" }, { key: "job", label: "Job", value: (r) => r.job, cell: (r) => JOBS[r.job] ?? r.job }, { key: "job_book", label: "Book" }, { key: "max_level", label: "Max level", num: true }, { key: "id", label: "Id", num: true }] },
  maps: { title: "Maps", api: "maps", sub: "Every map in the client with its street, region and how many monsters and NPCs it holds.", cols: [
    { key: "name", label: "Map" }, { key: "street", label: "Street" }, { key: "region", label: "Region" }, { key: "town", label: "Town", cell: (r) => yes(r.town) },
    { key: "mobs", label: "Monsters", num: true }, { key: "npcs", label: "NPCs", num: true }, { key: "id", label: "Id", num: true }] },
  scrolls: { title: "Scrolls", api: "scrolls", id: (r) => r.game_id, sub: "Every scroll in the client: what it goes on, its success and destroy chance and the stats it gives.", cols: [
    { key: "icon", label: "", value: () => 0, cell: icon }, { key: "name", label: "Scroll" }, { key: "target", label: "Goes on" }, { key: "success", label: "Success %", num: true },
    { key: "destroy", label: "Destroy %", num: true }, { key: "stats", label: "Stats", value: (r) => Object.keys(r.stats || {}).join(" "), cell: (r) => Object.entries(r.stats || {}).map(([k, v]) => `${k} +${v}`).join(", ") },
    { key: "price", label: "NPC price", num: true, cell: (r) => num(r.price) }] },
};

const secs = (ms) => (ms == null ? "" : (ms / 1000).toFixed(2) + " s");
const reach = (r) => (!r ? "" : r.shape === "circle" ? `circle, ${r.radius} px` : r.lt && r.rb ? `${Math.abs(r.rb.x - r.lt.x)} x ${Math.abs(r.rb.y - r.lt.y)} px` : r.shape || "");
/** A monster's attacks as the client times them. */
function attackTable(list) {
  if (!list?.length) return nothing;
  return html`<h3>Attacks</h3><div class="table-wrap"><table class="sort-table"><thead><tr><th>#</th><th>Type</th><th class="num">Damage %</th><th class="num">MP</th><th class="num">Hits after</th><th class="num">Lasts</th><th class="num">Pause after</th><th>Reach</th></tr></thead>
    <tbody>${list.map((a) => html`<tr><td>${a.index}</td><td>${a.magic ? "magic" : "physical"}${a.projectile ? ", projectile" : ""}${a.jump ? ", jump" : ""}</td><td class="num">${a.ratio ?? ""}</td><td class="num">${a.mpCost ?? ""}</td><td class="num">${secs(a.attackAfterMs)}</td><td class="num">${secs(a.durationMs)}</td><td class="num">${secs(a.afterDelayMs)}</td><td>${reach(a.range)}</td></tr>`)}</tbody></table></div>`;
}
/** The ground and platforms of a map, drawn from its footholds (game coordinates, y downward). */
function mapPlan(lines) {
  if (!lines?.length) return nothing;
  const xs = lines.flatMap((l) => [l.x1, l.x2]), ys = lines.flatMap((l) => [l.y1, l.y2]);
  const x = Math.min(...xs) - 40, y = Math.min(...ys) - 40, w = Math.max(...xs) - x + 40, h = Math.max(...ys) - y + 40;
  return html`<h3>Ground and platforms</h3><svg viewBox=${`${x} ${y} ${w} ${h}`} width="100%" height="320" role="img" aria-label="Plan of the map's ground and platforms">
    ${lines.map((l) => svg`<line x1=${l.x1} y1=${l.y1} x2=${l.x2} y2=${l.y2} stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"></line>`)}</svg>`;
}

const itemLink = (id, label) => (id ? html`<a href=${"/wiki/item.html?id=" + id}>${label}</a>` : label);
/** One entry of a list: its name (a link when the hub has the item), how many, and where a portal leads. */
const entry = (x) => {
  const label = x.name ?? x.item ?? x.to_name ?? x.id ?? JSON.stringify(x);
  const to = x.to_name && x.to_name !== label ? ` → ${x.to_name}` : "";
  return html`${itemLink(x.hub_id, label)}${x.count ? ` × ${x.count}` : ""}${to}${x.role ? ` (${x.role})` : ""}`;
};
/** What players saw a monster drop: the client itself has no drop tables. */
function dropTable(drops) {
  if (!drops?.items?.length) return nothing;
  return html`<h3>Drops</h3><p class="small muted">${drops.note}</p><div class="table-wrap"><table class="sort-table"><thead><tr><th>Item</th><th>Seen in Classic</th></tr></thead>
    <tbody>${drops.items.map((x) => html`<tr><td>${itemLink(x.hub_id, x.item)}</td><td>${x.seen_in_classic ? "yes" : x.note || "not yet"}</td></tr>`)}</tbody></table></div>`;
}

/** One record as a list: plain values as text, lists of { id, name } as short lists, objects as key: value. */
function detailView(d) {
  const val = (v) => {
    if (v == null || v === "") return "—";
    if (Array.isArray(v)) return v.length ? html`<ul class="small">${v.slice(0, 80).map((x) => html`<li>${x && typeof x === "object" ? entry(x) : String(x)}</li>`)}</ul>${v.length > 80 ? html`<p class="small muted">and ${v.length - 80} more</p>` : nothing}` : "—";
    if (typeof v === "object") return Object.keys(v).length ? Object.entries(v).map(([k, x]) => html`<div><small class="muted">${k.replace(/_/g, " ")}</small> ${val(x)}</div>`) : "—";
    return typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
  };
  return html`${d.icon ? itemIcon({ icon: d.icon, name: d.name }, { size: 32 }) : nothing}<div class="kpis">${Object.entries(d).filter(([k]) => k !== "icon" && k !== "attacks" && k !== "footholds" && k !== "drops_player_gathered").map(([k, v]) => html`<div class="kpi"><small>${k.replace(/_/g, " ")}</small><div>${val(v)}</div></div>`)}</div>${dropTable(d.drops_player_gathered)}${attackTable(d.attacks)}${mapPlan(d.footholds)}`;
}

const PAGE = 300;   // rows per request: the table draws only what is in view, the rest is fetched while you scroll (C5, server paged)
const view = createSeq();   // one generation for the page: a slower, older table or credit never draws over a newer one
async function showTable(part, ticket) {
  const P = PARTS[part], stale = () => !view.current(ticket);
  fresh(tileView(P.title, html`<label class="search-box"><input id="g-q" class="input" type="search" placeholder="Search ${P.title.toLowerCase()}" aria-label="Search ${P.title.toLowerCase()}" autocomplete="off"></label><div id="g-table"></div><div id="g-more"></div><div id="g-detail" class="stack"></div>`, { sub: P.sub, id: "part-" + part }), $("#page"));
  /** @type {any[]} */ let rows = []; let total = 0, q = "", gen = 0, busy = false, done = false, broken = false;
  const head = () => P.cols.map((c) => html`<th scope="col" class=${c.num ? "num" : ""}>${c.label}</th>`);   // the hub pages the rows: no sort buttons
  const draw = () => render(tableView({ columns: P.cols, rows, total, headTpl: head, sort: null, filters: false, empty: q ? "Nothing matches." : "Nothing in the client.", label: P.title,
    rowKey: (x) => (P.id ? P.id(x) : x.id), rowId: (x) => (P.id ? P.id(x) : x.id), onRange: ({ end }) => { if (end >= rows.length - 40) more(); } }), $("#g-table"));
  const status = () => { $("#status").textContent = `${total.toLocaleString()} ${P.title.toLowerCase()} from the game client${rows.length < total ? ` (${rows.length.toLocaleString()} loaded)` : ""}`; };
  async function more() {
    if (busy || done || broken || stale()) return;
    busy = true; const mine = gen; render(nothing, $("#g-more"));
    try {
      const url = `/api/game/${P.api}?limit=${PAGE}&offset=${rows.length}${q ? "&q=" + encodeURIComponent(q) : ""}`;
      // the first page of a table is static game data: the saved copy draws at once and the hub is asked again in the background (stale-while-revalidate, versioned key)
      const r = rows.length === 0 && !q ? await cached("game:" + P.api + ":first", () => hub(url, { ttl: 0 }), { version: "1", ttl: 3600e3 }) : await hub(url, { ttl: 600000 });
      if (mine !== gen || stale()) return;   // the search or the table changed while this page was on its way
      total = r.total; rows = rows.concat(r.items); done = rows.length >= total || !r.items.length; status(); draw();
    } catch (e) {
      if (mine !== gen || stale()) return;
      broken = true; if (!rows.length) draw();
      render(errorBanner({ message: "Could not load the rows", error: e, onRetry: () => { broken = false; more(); } }), $("#g-more"));
    } finally { if (mine === gen) busy = false; }
  }
  const restart = async () => { gen++; rows = []; total = 0; busy = false; done = false; broken = false; await more(); };
  const s0 = { status: /** @type {"loading"} */ ("loading"), fraction: 0.1, label: `Reading ${P.title.toLowerCase()} from the hub: the first ${PAGE} rows (1 of 1)`, startedAt: Date.now(), error: "" };
  drawProgress($("#g-table"), s0, Date.now(), () => pick(part)); $("#status").textContent = `Reading ${P.title.toLowerCase()}…`;
  await restart();
  if (stale()) return;   // another table was picked: its boxes are not ours to bind
  /** @type {any} */ let timer = 0; $("#g-q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { q = /** @type {any} */ (e.target).value.trim(); restart(); }, 250); });
  const detail = createSeq();
  const open = async (id) => {
    const box = $("#g-detail"), mine = detail.next(); render(html`<p class="muted small">Loading…</p>`, box);
    try { const d = await hub(`/api/game/${P.api}/${encodeURIComponent(id)}`, { ttl: 600000 }); if (!detail.current(mine) || stale()) return; render(tileView(d.name || `#${id}`, html`${detailView(d)}<div class="g-patch"></div>`, { sub: `Game id ${id}` }), box); box.scrollIntoView({ block: "nearest" });
      const pk = { mobs: "mob", npcs: "npc", quests: "quest", skills: "skill", maps: "map" }[P.api];
      if (pk) mountPatchHistory(box.querySelector(".g-patch"), pk === "skill" ? { kind: pk, q: d.name } : { kind: pk, id }); }
    catch (e) { if (detail.current(mine)) render(errorBanner({ message: "Could not load", error: e, onRetry: () => open(id) }), box); }
  };
  $("#g-table").onclick = (e) => { const tr = /** @type {any} */ (e.target).closest("tr[data-id]"); if (tr) open(tr.dataset.id); };
  $("#g-table").onkeydown = (e) => { const tr = /** @type {any} */ (e.target).closest("tr[data-id]"); if (tr && e.key === "Enter") open(tr.dataset.id); };
}

async function showShowcase(ticket) {
  fresh(tileView("Showcase", html`<div id="g-show"><p class="muted small">Loading…</p></div>`, { sub: "Items the client holds without a name, shown by their game icon; and the sprites when they have been extracted.", id: "part-showcase" }), $("#page"));
  const r = await hub("/api/game/showcase", { ttl: 600000 });
  if (!view.current(ticket)) return;
  const sprites = r.sprites?.available
    ? tableView({ columns: Object.keys(r.sprites.items[0] || { id: 0 }).map((k) => ({ key: k, label: k })), rows: r.sprites.items, sort: null, empty: "No sprites." })
    : html`<p class="empty">${r.sprites?.error || "No sprites extracted yet (data/game/sprites.json is missing)."}</p>`;
  render(html`<h3>Nameless items (${r.nameless.length})</h3>
    <div class="kpis">${r.nameless.map((x) => html`<figure class="kpi" title=${`${x.kind ?? ""} ${x.game_id}`}>${icon(x)}<figcaption class="small muted">${x.game_id}</figcaption></figure>`)}</div>
    <h3>Sprites${r.sprites?.available ? ` (${r.sprites.total})` : ""}</h3>${sprites}`, $("#g-show"));
  $("#status").textContent = `${r.nameless.length} nameless items`;
}

async function showCredit(ticket) {
  const m = await hub("/api/game/meta", { ttl: 600000 });
  if (!view.current(ticket)) return;
  const when = m.extracted_at ? new Date(m.extracted_at).toLocaleString() : "unknown";
  fresh(tileView("Game data", html`<p>${GAME_CREDIT}</p>
    <div class="kpis"><div class="kpi"><small>Client version</small><b>${m.client_version ?? "unknown"}</b></div><div class="kpi"><small>Extracted</small><b>${when}</b></div>
      <div class="kpi"><small>Method</small><div>${m.method}</div></div><div class="kpi"><small>Imported into the hub</small><div>${m.imported_at ? new Date(m.imported_at).toLocaleString() : "—"}</div></div></div>
    ${tableView({ columns: [{ key: "k", label: "Category" }, { key: "n", label: "Count", num: true, cell: (r) => num(r.n) }], rows: Object.entries(m.counts || {}).map(([k, n]) => ({ k, n })), sort: null, filters: false })}
    ${m.problems?.length ? html`<h3>Not in this client</h3><ul class="small">${m.problems.map((p) => html`<li>${p}</li>`)}</ul>` : nothing}`,
  { sub: "Where the game tables come from.", id: "part-credit" }), $("#page"));
  $("#status").textContent = `Client v${m.client_version}`;
}

let current = null;
async function pick(part) {
  if (!PARTS[part] && part !== "showcase" && part !== "credit") part = "monsters";
  current = part; drawWikiNav($(".hub-tabs"), part, pick);
  try { history.replaceState(null, "", "#" + part); } catch { /* ignore */ }
  const ticket = view.next();
  try { await (part === "showcase" ? showShowcase(ticket) : part === "credit" ? showCredit(ticket) : showTable(part, ticket)); }
  catch (e) { if (view.current(ticket)) render(errorBanner({ message: "Could not load", error: e, onRetry: () => location.reload() }), $("#page")); }
}

async function main() {
  /** @type {any} */ (window).__appLoading = true;
  // start the first page of the table in parallel with the shell setup (it used to wait for it): same key and url as showTable uses
  { const part = location.hash.slice(1) || "monsters", P = PARTS[part]; if (P) cached("game:" + P.api + ":first", () => hub(`/api/game/${P.api}?limit=${PAGE}&offset=0`, { ttl: 0 }), { version: "1", ttl: 3600e3 }).catch(() => {}); }
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: {
    about: "Monsters, NPCs, quests, skills, maps and scrolls as the game client holds them.",
    sources: [GAME_SOURCE] } });
  const load = startLoad({ label: "Loading game data" }); load.step("Loading the game list (1 of 1)", 0, 1);
  try { await pick(location.hash.slice(1) || "monsters"); load.done(); } catch (e) { load.fail(e); throw e; }
  window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (h && h !== current) pick(h); });
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
