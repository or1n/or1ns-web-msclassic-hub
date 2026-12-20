// Wiki page: data health, backup and the skill catalog (split from main.mjs).
import { keepPosition } from "/shared/js/keep-position.mjs";
import { enhanceInputs } from "/shared/js/inputs.mjs";
import { fmt, ago, bindSort } from "/shared/js/bento.mjs";
import { html, nothing, live, draw, fresh, sty } from "/shared/js/view.mjs";
import { tableView } from "/shared/js/table-view.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { getNewData } from "/shared/js/hub.mjs";
import { $, HUB, empty, get, icon, named } from "./wiki-items.mjs";
import { scanPanel } from "./wiki-lists.mjs";

// ---------- data health ----------
const HEALTH_COLS = [{ key: "name", label: "Category" }, { key: "count", label: "Items", num: true }, { key: "fix", label: "Fix", cell: (r) => html`<button class="btn btn--sm" data-fix-icons=${r.name} type="button">Icons</button> <button class="btn btn--sm" data-fix-prices=${r.name} type="button">Prices</button>` }];
// Items that are in the game files but cannot be got: the apps hide them, the database and this Wiki keep them. You can overrule the rule per item.
const UN = { category: "", sub: "", q: "", only: "" };
export async function renderUnavailable() {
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

export async function renderHealth() {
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
export async function renderSkills() {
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
