import { drawWikiNav } from "./wiki-nav.mjs";
// Wiki Nexon page: what the hub saved from nexon.com/maplestory. Tabs: Changes (patch notes), Posts (saved text), Dyeable (item list).
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { fmt } from "/shared/js/bento.mjs";
import { html, draw as paint, sty } from "/shared/js/view.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { drawProgress } from "/shared/js/lazy-section.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { createSeq } from "./web-logic.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const TYPES = ["buff", "nerf", "new", "removed", "fix", "change"];
const KINDS = ["skill", "item", "npc", "quest", "mob", "map"];
const LINKS = { item: "/wiki/#items", skill: "/wiki/game.html#game-skills", npc: "/wiki/game.html#npcs", quest: "/wiki/game.html#quests", mob: "/wiki/game.html#monsters", map: "/wiki/game.html#maps" };
const EMPTY = "Nothing saved yet. The extension reads nexon.com every 3 hours; open www.nexon.com/maplestory once to start it.";
const S = { tab: "changes", type: "", kind: "", q: "", since: "", until: "", changes: null, posts: null, postKind: "news", postQ: "", post: null, dye: null, dyeQ: "", busy: "", err: "", t0: 0, gv: null };
const say = (t) => { $("#status").textContent = t; };
const qs = (o) => Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
const stateLine = (t) => html`<p class="muted small" role="status">${t}</p>`;

const seqs = { changes: createSeq(), posts: createSeq(), dyeable: createSeq(), post: createSeq() };   // one per kind: only the newest answer of each is kept
const SLOT = { changes: "changes", posts: "posts", dyeable: "dye" };
async function load(what) {
  const mine = seqs[what].next();
  S.busy = what; S.err = ""; S.t0 = Date.now(); draw();
  const tick = setInterval(() => { if (S.busy) draw(); }, 500);   // the time left keeps moving while the hub answers
  let got = null, err = "";
  try {
    if (what === "changes") got = await hub("/api/nexon/changes?" + qs({ type: S.type, kind: S.kind, q: S.q, since: S.since, until: S.until, limit: 500 }), { ttl: 0 });
    else if (what === "posts") got = await hub("/api/nexon/posts?" + qs({ kind: S.postKind, q: S.postQ, limit: 200 }), { ttl: 0 });
    else if (what === "dyeable") got = await hub("/api/nexon/dyeable", { ttl: 0 });
  } catch (e) { err = /404/.test(e.message) ? "The hub does not have the Nexon routes yet: restart the hub. (" + e.message + ")" : e.message; }
  clearInterval(tick);
  if (!seqs[what].current(mine)) return;
  if (got) S[SLOT[what]] = got;
  if (S.busy === what) { S.busy = ""; S.err = err; }
  draw();
}
async function openPost(kind, id) {
  const mine = seqs.post.next();
  S.busy = "post"; S.err = ""; draw();
  let post = null, err = "";
  try { post = { kind, id, ...(await hub(`/api/nexon/post/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, { ttl: 0 })) }; } catch (e) { err = e.message; }
  if (!seqs.post.current(mine)) return;
  if (post) S.post = post;
  if (S.busy === "post") { S.busy = ""; S.err = err; }
  draw();
}
/** Leaves the open post; a post still on its way is dropped. */
const closePost = () => { seqs.post.next(); S.post = null; if (S.busy === "post") S.busy = ""; };
const ent = (r) => (r.entity_id && LINKS[r.entity_kind] ? html`<a href=${LINKS[r.entity_kind]} title=${`Open ${r.entity_kind} list in the wiki`}>${r.entity || r.entity_kind + " " + r.entity_id}</a>` : html`${r.entity || r.subject || ""}`);

function changesView() {
  const c = S.changes, counts = c?.counts || {};
  const chip = (t) => html`<button type="button" class="nx-chip" data-type=${t} aria-pressed=${String(S.type === t)}>${t || "all"}${t ? html` <span class="muted small">${fmt(counts[t] || 0)}</span>` : html` <span class="muted small">${fmt(c?.total || 0)}</span>`}</button>`;
  const days = new Map();
  for (const r of c?.rows || []) { const d = (r.date || "").slice(0, 10) || "undated"; (days.get(d) || days.set(d, []).get(d)).push(r); }
  return html`<form class="nx-bar" id="nx-filters" role="search" aria-label="Filter patch note changes">
    ${["", ...TYPES].map(chip)}
    <select id="nx-kind" aria-label="Kind of thing"><option value="">any kind</option>${KINDS.map((k) => html`<option value=${k} ?selected=${S.kind === k}>${k}</option>`)}</select>
    <input id="nx-q" type="search" placeholder="Search name or text" aria-label="Search changes" .value=${S.q}>
    <label class="small">from <input id="nx-since" type="date" .value=${S.since}></label><label class="small">to <input id="nx-until" type="date" .value=${S.until}></label>
    <button class="btn btn--sm" type="submit" ?disabled=${S.busy === "changes"}>${S.busy === "changes" ? "Loading…" : "Apply"}</button></form>
    ${c && c.total > c.rows.length ? stateLine(`The newest ${fmt(c.rows.length)} of ${fmt(c.total)} matching changes are shown: narrow the dates or filters to see the rest.`) : ""}
    ${!c ? stateLine(S.busy ? "Loading changes…" : EMPTY) : !c.rows.length ? stateLine("No change matches these filters. " + (c.total ? "" : EMPTY)) :
      [...days].map(([d, rows]) => html`<h3 class="nx-day">${d} <span class="muted small">${rows.length} changes</span></h3>${rows.map((r) => html`<div class="nx-row">
        <span><span class=${"nx-t nx-t--" + r.type}>${r.type}</span></span>
        <span><b>${ent(r)}</b> ${r.property ? html`<span class="muted small">${r.property}</span>` : ""} ${r.from != null && r.from !== "" || r.to != null && r.to !== "" ? html`<span>${r.from ?? ""} → ${r.to ?? ""}</span>` : ""}
        <br><span class="small">${r.text}</span> <span class="muted small">${r.job ? r.job + " · " : ""}${r.domain ? r.domain + " · " : ""}<a href=${r.url} target="_blank" rel="noopener noreferrer">${r.post || "post"}</a></span></span></div>`)}`)}`;
}
function postsView() {
  const p = S.posts;
  return html`<form class="nx-bar" id="nx-pform" role="search" aria-label="Search saved posts">
    <select id="nx-pk" aria-label="Kind of post"><option value="news" ?selected=${S.postKind === "news"}>News</option><option value="general-post" ?selected=${S.postKind === "general-post"}>General posts</option></select>
    <input id="nx-pq" type="search" placeholder="Search posts" aria-label="Search posts" .value=${S.postQ}>
    <button class="btn btn--sm" type="submit" ?disabled=${S.busy === "posts"}>${S.busy === "posts" ? "Loading…" : "Search"}</button></form>
    ${S.post ? html`<div><button class="btn btn--sm" type="button" id="nx-back">← Posts</button> <b>${S.post.name}</b> <span class="muted small">${S.post.live_date || ""}</span>
      ${S.post.url ? html` <a href=${S.post.url} target="_blank" rel="noopener noreferrer">Open on nexon.com</a>` : ""}<div class="nx-text" tabindex="0" aria-label="Saved post text">${S.post.text || "No text saved."}</div></div>`
    : !p ? stateLine(S.busy ? "Loading posts…" : EMPTY) : !(p.posts || p.rows || p.items || []).length ? stateLine("No saved posts match. " + EMPTY)
    : html`<ul class="nx-list">${(p.posts || p.rows || p.items).map((x) => html`<li><button type="button" class="nx-item" data-kind=${x.kind || S.postKind} data-id=${x.id ?? x.post_id}>${x.name || x.title} <span class="muted small">${x.live_date || x.date || ""}</span></button></li>`)}</ul>`}`;
}
function dyeView() {
  const d = S.dye, q = S.dyeQ.toLowerCase(), items = (d?.items || []).filter((i) => !q || i.name.toLowerCase().includes(q));
  return html`<div class="nx-bar"><input id="nx-dq" type="search" placeholder="Search dyeable items" aria-label="Search dyeable items" .value=${S.dyeQ}>
    ${d ? html`<span class="muted small">${fmt(items.length)} shown of ${fmt(d.count ?? d.items.length)} · ${fmt(d.matched ?? 0)} matched to hub items${d.updated ? " · saved " + String(d.updated).slice(0, 10) : ""}</span>${d.url ? html` <a href=${d.url} target="_blank" rel="noopener noreferrer">Original post</a>` : ""}` : ""}</div>
    ${!d ? stateLine(S.busy ? "Loading dyeable list…" : EMPTY) : !items.length ? stateLine(d.items?.length ? "No dyeable item matches your search." : EMPTY)
    : html`<ul class="nx-list">${items.slice(0, 1000).map((i) => html`<li class="nx-row" ${sty("grid-template-columns:1fr")}>${i.item_id ? html`<span><a href=${"/wiki/item.html?id=" + i.item_id} title=${"Hub item " + i.item_id}>${i.name}</a><span class="nx-badge">in hub</span></span>` : html`<span>${i.name}</span>`}</li>`)}</ul>`}`;
}
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "unknown");
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { dateStyle: "medium" }) : "?");
/** The "Game version and maintenance" block: our extract, the newest update post, and maintenance times in the visitor's own time zone. */
function versionView() {
  const g = S.gv; if (!g) return S.gvFailed ? "" : html`<div class="nx-version" aria-hidden="true"></div>`;   // the block keeps its room while it loads
  const m = g.maintenance || {}, ex = g.extract || {}, n = g.latest_news;
  return tile("Game version and maintenance", html`<ul class="nx-list">
    <li class="nx-row" ${sty("grid-template-columns:1fr")}><span>Our extract: ${ex.version ? "v" + ex.version + " (inferred)" : "version unknown"}, build ${ex.build || "?"}, made ${when(ex.extracted_at)}</span></li>
    <li class="nx-row" ${sty("grid-template-columns:1fr")}><span>Newest update: ${n ? html`${n.version ? "v" + n.version + ", " : ""}${day(n.date)}, ${n.title}` : "none saved"}</span></li>
    <li class="nx-row" ${sty("grid-template-columns:1fr")}><span>${g.up_to_date === true ? "The game files are up to date." : g.up_to_date === false ? "The game files may be out of date." : "Cannot tell if the game files are up to date."} ${g.reason}</span></li>
    <li class="nx-row" ${sty("grid-template-columns:1fr")}><span>${m.current ? "Maintenance is running now." : m.next ? html`Next maintenance (${m.next.kind}): ${when(m.next.start)} to ${when(m.next.end)}` : "No maintenance is scheduled in the saved posts."}</span></li>
    ${(m.recent || []).slice(0, 6).map((r) => html`<li class="nx-row" ${sty("grid-template-columns:1fr")}><span>${day(r.start)} ${r.kind}${r.emergency ? " (emergency)" : ""}${r.scope === "cash-shop" ? ", Cash Shop only" : ""}: ${r.start ? when(r.start) : "time not read"}${r.end ? " to " + when(r.actual_end || r.end) : ""}${r.compensation_hours ? ", " + r.compensation_hours + " h Cash Shop extension" : ""}${r.version ? ", v" + r.version : ""}</span></li>`)}
  </ul>`, { sub: "Read from the saved Nexon posts and your game-file extract." });
}
const TABS = [["changes", "Changes"], ["posts", "Posts"], ["dyeable", "Dyeable"]];
function draw() {
  const c = S.changes?.counts;
  paint(html`${versionView()}<div class="seg" role="tablist" aria-label="Nexon data">${TABS.map(([id, label]) => html`<button type="button" class="seg__btn" role="tab" data-tab=${id} aria-selected=${String(S.tab === id)}>${label}</button>`)}</div>
    ${c && S.tab === "changes" ? html`<p class="small muted">${TYPES.map((t) => `${t} ${fmt(c[t] || 0)}`).join(" · ")}</p>` : ""}
    <div id="nx-prog" class="ui-lazy-status" ?hidden=${!S.busy}></div>${S.err ? errorBanner({ message: "Could not read the Nexon data", error: { message: S.err }, onRetry: () => load(S.busy || S.tab) }) : ""}
    ${tile(TABS.find((t) => t[0] === S.tab)[1], S.tab === "changes" ? changesView() : S.tab === "posts" ? postsView() : dyeView(), { sub: S.tab === "changes" ? "Buffs, nerfs and other changes read from patch notes, by date." : S.tab === "posts" ? "The post text the hub saved, as read from nexon.com." : "Items the dye post lists, matched to hub items by name." })}`, $("#page"));
  say(S.busy ? "Working: " + S.busy + "…" : S.err ? "Error" : "Ready");
  const pg = document.getElementById("nx-prog"); if (pg && S.busy) drawProgress(pg, { status: "loading", fraction: 0.15, label: "Reading Nexon " + S.busy + " from the hub", startedAt: S.t0 || Date.now(), error: "" }, Date.now(), () => load(S.busy));
}
function bind() {
  const root = $("#page");
  root.addEventListener("click", (e) => {
    const t = /** @type {any} */ (e.target);
    const tab = t.closest("[data-tab]"); if (tab) { S.tab = tab.dataset.tab; closePost(); draw(); if (!S[S.tab === "dyeable" ? "dye" : S.tab]) load(S.tab); return; }
    const ch = t.closest("[data-type]"); if (ch) { S.type = ch.dataset.type; load("changes"); return; }
    const it = t.closest("[data-id]"); if (it) { openPost(it.dataset.kind, it.dataset.id); return; }
    if (t.closest("#nx-back")) { closePost(); draw(); }
  });
  root.addEventListener("submit", (e) => {
    e.preventDefault(); const f = /** @type {any} */ (e.target).id;
    if (f === "nx-filters") { S.kind = $("#nx-kind").value; S.q = $("#nx-q").value; S.since = $("#nx-since").value; S.until = $("#nx-until").value; load("changes"); }
    else { S.postKind = $("#nx-pk").value; S.postQ = $("#nx-pq").value; closePost(); load("posts"); }
  });
  root.addEventListener("input", (e) => { if (/** @type {any} */ (e.target).id === "nx-dq") { S.dyeQ = /** @type {any} */ (e.target).value; draw(); $("#nx-dq").focus(); } });
}
async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", arrange: ["#page"], defaultNav: "left", defaultShape: "soft", footer: { about: "What the hub saved from nexon.com/maplestory." } });
  drawWikiNav(document.querySelector(".hub-tabs"), "nexon");
  bind(); draw(); hub("/api/game/version", { ttl: 60000 }).then((g) => { S.gv = g; draw(); }).catch(() => { S.gvFailed = true; draw(); });
  await load("changes");
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
