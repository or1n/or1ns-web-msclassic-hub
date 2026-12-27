// D6: the wiki back-end pages (formulas, classes, skills, shops, crafting). The hub serves each as a page of declared fields (/api/wiki/<page>)
// with server-side search and sort; this page only asks and draws. Every item name links to the item page.
import { startLoad } from "/shared/js/loader.mjs";
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { tileView } from "/shared/js/parts.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { drawProgress } from "/shared/js/lazy-section.mjs";
import { itemLink } from "/shared/js/item-link.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { nameRole } from "/shared/js/name-role.mjs";
import { html, draw as paint, live, nothing } from "/shared/js/view.mjs";
import { createSeq } from "./web-logic.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const num = (v) => (v == null ? "—" : Number(v).toLocaleString());
const LIMIT = 50;
const pictured = (r, name) => html`<span class="icon-cell">${itemIcon({ icon_url: r.icon_url, name }, { size: 28 })}<span>${itemLink({ name })}</span></span>`;
const ing = (r) => html`${(r.ingredients || []).map((i) => html`<span class="icon-cell">${itemIcon({ icon_url: i.icon_url, name: i.name }, { size: 20 })}<span>${i.qty}× ${itemLink({ name: i.name })}</span></span>`)}`;
const PAGES = {
  formulas: { label: "Formulas", cols: [["group", "Group"], ["name", "Formula"], ["formula", "Rule", (r) => html`<code>${r.formula}</code>`, false], ["inputs", "Sample inputs", (r) => html`<code>${r.inputs}</code>`, false], ["result", "Result (computed by the hub)", (r) => html`<b>${r.result ?? "—"}</b>`, false], ["source", "Source", null, false]], hint: "The hub runs the real function with the sample inputs; the browser does no maths." },
  classes: { label: "Classes and jobs", cols: [["job", "Job"], ["class", "Class"], ["tier", "Tier", null], ["parent", "From"], ["min_level", "Advance at level", (r) => num(r.min_level)], ["skills", "Skills", (r) => num(r.skills)]], hint: "3rd and 4th job are parked until the game has them." },
  skills: { label: "Skills", cols: [["name", "Skill", (r) => html`<span class="icon-cell">${itemIcon({ icon_url: r.icon_url, name: r.name }, { size: 28 })}<b>${r.name}</b></span>`], ["job", "Job"], ["rank", "Rank"], ["max_level", "Max level", (r) => num(r.max_level)], ["prerequisite", "Needs", null, false], ["description", "What it does", null, false]], hint: "From the skill catalog; parked jobs hidden." },
  shops: { label: "NPC shops", cols: [["item", "Item", (r) => pictured(r, r.item)], ["price", "Price", (r) => num(r.price)], ["shop", "NPC", (r) => nameRole({ name: r.npc, role: r.role })], ["town", "Town"], ["map", "Map", null, false]], hint: "Search an item name to see where it is sold." },
  crafting: { label: "Crafting", cols: [["name", "Makes", (r) => pictured(r, r.name)], ["discipline", "Discipline"], ["kind", "Kind"], ["level", "Level", (r) => num(r.level)], ["ingredients", "Needs", ing, false], ["exp", "EXP", (r) => num(r.exp)], ["cost", "Cost", (r) => num(r.cost)]], hint: "Every item name opens its item page." },
  citizenship: { label: "Citizenship", cols: [["grade", "Grade", (r) => num(r.grade)], ["title", "Title", (r) => html`<b>${r.title}</b>${r.vip_dailies ? " (VIP dailies)" : ""}`], ["level", "Level", (r) => num(r.level)], ["contribution", "Contribution", (r) => r.contribution == null ? r.contribution_note || "—" : num(r.contribution)], ["shop_discount", "Shop discount", (r) => r.shop_discount + "%"], ["storage_discount", "Storage discount", (r) => r.storage_discount + "%"], ["storage_fee", "Storage fee", (r) => num(r.storage_fee) + " mesos"]], hint: "The ten grades of the town citizenship (Henesys, Kerning City): what each needs and gives." },
  spawns: { label: "Spawn positions", cats: true, cols: [["kind", "Kind"], ["name", "Name"], ["level", "Level", (r) => num(r.level)], ["map", "Map"], ["x", "Position", (r) => r.x + ", " + r.y, false], ["roam_left", "Roams (x)", (r) => r.roam_left + " to " + r.roam_right, false], ["mob_time", "Respawn time", (r) => r.kind === "npc" ? "—" : r.mob_time < 0 ? "no respawn" : r.mob_time ? r.mob_time + " s" : "map default"]], hint: "Every monster and NPC spawn point of every map, from the game files. Positions are in map pixels." },
  reach: { label: "Weapon reach", cats: true, cols: [["weapon", "Weapon"], ["level_group", "Level group"], ["action", "Action"], ["width", "Width", (r) => num(r.width)], ["height", "Height", (r) => num(r.height)], ["lt_x", "Box (left top, right bottom)", (r) => r.lt_x + ", " + r.lt_y + " / " + r.rb_x + ", " + r.rb_y, false]], hint: "Melee hit boxes in pixels from the character, who faces left." },
  hitareas: { label: "Skill hit areas", cats: true, cols: [["source", "Source"], ["skill_id", "Skill id"], ["name", "Skill"], ["level", "Level", (r) => num(r.level)], ["used_by", "Cast by", null, false], ["width", "Width", (r) => num(r.width)], ["height", "Height", (r) => num(r.height)], ["reach", "Range", (r) => num(r.reach)]], hint: "Boxes in pixels; a dash means the client holds no box or range. Item skills have none." },
  looks: { label: "Hair, face, skin", cats: true, cols: [["kind", "Kind"], ["id", "Id"], ["name", "Name"], ["gender", "Gender"], ["pools", "Offered as", null, false]], hint: "Every hair, face and skin record in the client, with the starter, mystery and signature pools." },
  api: { label: "Our API", cols: [["method", "Method"], ["path", "Path", (r) => html`<code>${r.path}</code>`], ["summary", "What it does", null, false]], hint: "Every route of the back end, from docs/openapi.json. Search a path or a word." },
};
const S = { page: "formulas", q: "", cat: "", sort: null, dir: "asc", offset: 0, data: null, err: null, busy: false, t0: 0 };
/** @type {any} */ let timer = 0;

const seq = createSeq();
async function load() {
  const mine = seq.next(), page = S.page;
  S.busy = true; S.t0 = Date.now(); draw();
  const tick = setInterval(() => { if (S.busy) paintProgress(); }, 250);   // the time left keeps moving while the hub answers
  const qs = new URLSearchParams({ limit: String(LIMIT), offset: String(S.offset), dir: S.dir }); if (S.q) qs.set("q", S.q); if (S.cat) qs.set("cat", S.cat); if (S.sort) qs.set("sort", S.sort);
  let data = null, err = null;
  try { data = await hub(`/api/wiki/${page}?${qs}`, { ttl: 0 }); } catch (e) { err = e; }
  clearInterval(tick);
  if (!seq.current(mine)) return;   // another page, search or sort was asked for meanwhile
  if (data) { S.data = data; $("#status").textContent = `${PAGES[page].label}: ${data.total} rows, sorted by ${data.sort} (${data.dir})`; }
  S.err = err; S.busy = false; draw();
}
function paintProgress() { const el = document.getElementById("wprog"); if (el) drawProgress(el, { status: "loading", fraction: 0.15, label: "Reading " + PAGES[S.page].label + " from the hub", startedAt: S.t0, error: "" }, Date.now(), load); }
function head([key, label, , sortable = true]) {
  if (!sortable) return html`<th scope="col">${label}</th>`;
  const on = (S.sort || S.data?.sort) === key;
  return html`<th scope="col" aria-sort=${on ? (S.dir === "desc" ? "descending" : "ascending") : "none"}><button type="button" class="btn btn--ghost btn--sm" data-sort=${key}>${label}${on ? (S.dir === "desc" ? " ▼" : " ▲") : ""}</button></th>`;
}
function draw() {
  const P = PAGES[S.page], d = S.data;
  paint(html`
    <div class="seg" role="group" aria-label="Which page">${Object.entries(PAGES).map(([id, p]) => html`<button type="button" class="seg__btn" data-page=${id} aria-pressed=${String(id === S.page)}>${p.label}</button>`)}</div>
    ${tileView(P.label, html`
      <p class="small muted">${P.hint}</p>
      <label class="field"><span class="field__label">Search</span><input type="search" id="wq" .value=${live(S.q)} placeholder="Type to search" aria-label=${"Search " + P.label}></label>
      ${P.cats && d?.categories ? html`<div class="seg" role="group" aria-label="Category">${["", ...d.categories].map((c) => html`<button type="button" class="seg__btn" data-cat=${c} aria-pressed=${String(c === S.cat)}>${c || "All"}</button>`)}</div>` : nothing}
      <div id="wprog" class="ui-lazy-status" ?hidden=${!S.busy}></div>${S.err ? errorBanner({ message: "Could not load this page", error: S.err, onRetry: load }) : !d ? nothing : d.rows.length ? html`
        <div class="table-wrap"><table class="table"><thead><tr>${P.cols.map(head)}</tr></thead><tbody>${d.rows.map((r) => html`<tr>${P.cols.map((c) => html`<td>${c[2] ? c[2](r) : r[c[0]] ?? "—"}</td>`)}</tr>`)}</tbody></table></div>
        <p class="small">${S.offset + 1}–${S.offset + d.rows.length} of ${num(d.total)}
          <button type="button" class="btn btn--sm" data-step="-1" ?disabled=${S.offset === 0 || S.busy}>Previous</button>
          <button type="button" class="btn btn--sm" data-step="1" ?disabled=${S.offset + LIMIT >= d.total || S.busy}>Next</button></p>`
        : html`<p class="empty">Nothing matches "${S.q}". Clear the search to see every row.</p>`}`, { sub: S.busy ? "Loading…" : nothing })}`, $("#page"));
  if (S.busy) paintProgress();
}
document.addEventListener("click", (e) => {
  const t = /** @type {any} */ (e.target);
  const pg = t.closest("[data-page]"), so = t.closest("[data-sort]"), st = t.closest("[data-step]"), ct = t.closest("[data-cat]");
  if (pg) { S.page = pg.dataset.page; S.q = ""; S.cat = ""; S.sort = null; S.dir = "asc"; S.offset = 0; S.data = null; history.replaceState(null, "", "#" + S.page); load(); }
  else if (ct) { S.cat = ct.dataset.cat; S.offset = 0; load(); }
  else if (so) { S.dir = S.sort === so.dataset.sort && S.dir === "asc" ? "desc" : "asc"; S.sort = so.dataset.sort; S.offset = 0; load(); }
  else if (st) { S.offset = Math.max(0, S.offset + Number(st.dataset.step) * LIMIT); load(); }
});
document.addEventListener("input", (e) => { const t = /** @type {any} */ (e.target); if (t.id !== "wq") return; S.q = t.value; S.offset = 0; clearTimeout(timer); timer = setTimeout(load, 250); });

async function main() {
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "Wiki back end: documented formulas, jobs, skills, NPC shops, crafting, spawns, reach, hit areas and looks, served by the hub.", sources: [{ name: "MapleStory Classic client (Nexon), meowdb", url: "/wiki/game.html#credit", used: "Game data; the art is by Nexon." }] } });
  drawWikiNav(document.querySelector(".hub-tabs"), "wikidata");
  const h = location.hash.slice(1); if (PAGES[h]) S.page = h;
  const l = startLoad({ label: "Loading the wiki data" }); l.step("Reading the first page", 0, 1);
  try { await load(); l.done(); } catch (e) { l.fail(e); }
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
