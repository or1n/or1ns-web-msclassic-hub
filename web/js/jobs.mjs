import { drawWikiNav } from "./wiki-nav.mjs";
// Wiki Jobs page (ROADMAP D8): queue extension jobs, follow progress with a bar and an ETA, stop and retry. Numbers come from /api/jobs/queue.
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub, hubPost } from "/shared/js/hub.mjs";
import { html, draw as paint } from "/shared/js/view.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { skeletonTable, emptyState, errorBanner } from "/shared/js/data-states.mjs";
import { queueJob, fmtEta } from "./job-launch.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const SUBS = ["Claw", "Gloves", "Cape", "Earring", "Hat", "Top", "Bottom", "Overall", "Shoes", "Shield", "Weapon"];
const CLASSES = ["Any", "Thief", "Warrior", "Magician", "Bowman", "Pirate"];
const KIND_TEXT = { "equip-db": "Equip database", "nx-snapshot": "NX snapshot", "nx-history": "NX history", "scroll-data": "Scroll data", "items-scan": "Item scan", "list-prices": "List prices", "cozy-history": "Sales history", "mesowatch-scan": "meso.watch scan", "card-scan": "meowdb cards", "history-scan": "meowdb history", "chart-data": "Item charts" };
const S = { jobs: null, err: null, actionError: null, note: "", busy: "" };   // err: the queue read; actionError: a failed Queue, Stop or Retry
const say = (t) => { $("#status").textContent = t; };
let timer = null;

async function refresh() {
  try { S.jobs = (await hub("/api/jobs/queue?limit=50", { ttl: 0 })).jobs; S.err = null; } catch (e) { S.err = e; }
  draw(); schedule();
}
// poll fast while something runs, slowly otherwise; never in a hidden tab
function schedule() {
  clearTimeout(timer);
  const live = (S.jobs || []).some((j) => j.status === "running" || j.status === "pending");
  timer = setTimeout(() => { if (document.hidden) schedule(); else refresh(); }, live ? 2500 : 15000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

async function act(id, what) {
  S.busy = id + what; S.actionError = null; S.note = ""; draw();
  try { const r = await hubPost(`/api/jobs/${id}/${what}`, {}); S.note = what === "stop" ? "Stop asked: a running job stops with its next report and keeps what it read." : "Back in the queue."; if (what === "retry" && r.job?.open_url) window.open(r.job.open_url, "_blank", "noopener"); }
  catch (e) { S.actionError = e; }
  S.busy = ""; await refresh();
}

function launcher() {
  const submit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), kind = String(f.get("kind"));
    const params = {};
    if (kind === "equip-db") {
      params.subs = f.getAll("sub").map(String); params.jobs = f.getAll("cls").map(String);
      params.min_level = Number(f.get("min")) || 0; params.max_level = Number(f.get("max")) || 60;
      params.resume = f.get("resume") === "on"; params.only_missing = f.get("missing") === "on";
      params.url = "https://cozy.markets/items?cat=Equip";
    } else if (kind === "scroll-data") { params.scan = f.get("scan") === "on"; params.max_items = Number(f.get("maxitems")) || 40; params.url = "https://cozy.markets/items?cat=Use&sub=Scroll"; }
    S.busy = "launch"; S.actionError = null; S.note = ""; draw();
    try { await queueJob(kind, params); S.note = `${KIND_TEXT[kind] || kind} queued: the site opened in a new tab, the extension runs it there.`; }
    catch (err) { S.actionError = err; }
    S.busy = ""; await refresh();
  };
  const chk = (name, v, on) => html`<label><input type="checkbox" name=${name} value=${v} ?checked=${on}> ${v}</label>`;
  return html`<form class="jb-form" @submit=${submit}>
    <div class="jb-row"><label>Job <select name="kind" aria-label="Kind of job">${["equip-db", "scroll-data", "nx-snapshot", "nx-history", "chart-data"].map((k) => html`<option value=${k}>${KIND_TEXT[k]}</option>`)}</select></label></div>
    <fieldset class="jb-form"><legend>Equip database options</legend>
      <div class="jb-chips" role="group" aria-label="Sub categories">${SUBS.slice(0, 9).map((s) => chk("sub", s, true))}</div>
      <div class="jb-chips" role="group" aria-label="Classes">${CLASSES.slice(0, 2).map((c) => chk("cls", c, true))}${CLASSES.slice(2).map((c) => chk("cls", c, false))}</div>
      <div class="jb-row"><label>Level from <input type="number" name="min" min="0" max="250" value="0"></label><label>to <input type="number" name="max" min="1" max="250" value="60"></label>
        <label><input type="checkbox" name="resume" checked> Resume a retried job</label><label><input type="checkbox" name="missing"> Only items missing details</label></div>
    </fieldset>
    <fieldset class="jb-form"><legend>Scroll data options</legend>
      <div class="jb-row"><label><input type="checkbox" name="scan" checked> Also read the listings of the most traded scrolls</label><label>How many <input type="number" name="maxitems" min="1" max="200" value="40"></label></div>
    </fieldset>
    <div class="jb-row"><button class="btn" type="submit" ?disabled=${S.busy === "launch"}>${S.busy === "launch" ? "Queuing…" : "Queue and open the site"}</button>
      <span class="muted small">The options of the other kinds are ignored. NX snapshot, NX history and Item charts need no options (Item charts reads the chart of each item page the hub has no chart for yet).</span></div>
  </form>`;
}

function queueTable() {
  if (S.err && !S.jobs) return errorBanner({ message: "The job queue did not load", error: S.err, onRetry: refresh });
  if (!S.jobs) return skeletonTable({ rows: 5, cols: 6, label: "Loading the job queue" });
  if (!S.jobs.length) return emptyState({ kind: "none", what: "jobs", hint: "Queue one above, or press a Get missing cell on the Scanning page." });
  return html`<div class="table-wrap"><table class="table table--compact"><thead><tr><th>Job</th><th>Status</th><th>Progress</th><th>ETA</th><th>Tries</th><th>Started</th><th></th></tr></thead><tbody>
    ${S.jobs.map((j) => html`<tr>
      <td><span class="strong">${KIND_TEXT[j.kind] || j.kind}</span><br><span class="muted small">${j.id}${j.items ? ` · ${j.items} items` : ""}</span></td>
      <td><span class=${"jb-st jb-st--" + j.status}>${j.status}</span>${j.stop_requested && j.status === "running" ? html` <span class="muted small">stopping…</span>` : ""}</td>
      <td>${j.pct != null ? html`<progress class="jb-bar" max="100" value=${j.pct} aria-label=${`${j.pct}% of ${j.kind}`}></progress> <span class="small">${j.pct}%</span>` : ""}<br><span class="muted small">${j.progress || ""}</span>${j.error && j.status !== "done" ? html`<br><span class="small is-down">${j.error}</span>` : ""}</td>
      <td>${j.status === "running" ? fmtEta(j.eta_s) || html`<span class="muted">measuring…</span>` : j.status === "pending" && j.retry_in_s ? html`<span class="muted small">retry in ${fmtEta(j.retry_in_s)}</span>` : ""}</td>
      <td>${j.attempts} of ${j.max_attempts}</td>
      <td class="small">${j.started_at ? j.started_at.replace("T", " ").slice(0, 16) : j.created_at ? "queued " + j.created_at.replace("T", " ").slice(0, 16) : ""}</td>
      <td><div class="jb-act">
        ${j.can_stop ? html`<button class="btn btn--sm" type="button" ?disabled=${S.busy === j.id + "stop"} @click=${() => act(j.id, "stop")} title="Stop this job and keep what it already read">Stop</button>` : ""}
        ${j.can_retry ? html`<button class="btn btn--sm" type="button" ?disabled=${S.busy === j.id + "retry"} @click=${() => act(j.id, "retry")} title="Queue it again; it resumes from its checkpoint">Retry</button>` : ""}
        ${j.open_url ? html`<a class="btn btn--sm" href=${j.open_url} target="_blank" rel="noopener">Open to run</a>` : ""}
      </div></td></tr>`)}</tbody></table></div>`;
}

function draw() {
  paint(html`${tile("1 · Queue a job", launcher(), { sub: "The hub stores the job and opens the site; the extension in that tab runs it, reports progress here and can be stopped from here." })}
    ${tile("2 · Queue", html`${S.actionError ? errorBanner({ message: "That did not work", error: S.actionError }) : ""}${S.note ? html`<p class="small muted" role="status">${S.note}</p>` : ""}${queueTable()}`, { sub: "Failed jobs retry by themselves (30 s, 2 min, 10 min, three tries) while their tab is open. Stop keeps the data already read." })}`, $("#page"));
  const live = (S.jobs || []).filter((j) => j.status === "running").length, wait = (S.jobs || []).filter((j) => j.status === "pending").length;
  say(S.jobs ? `${live} running, ${wait} waiting, ${S.jobs.length} shown` : "");
}

async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", arrange: ["#page"], defaultNav: "left", defaultShape: "soft", footer: { about: "Extension jobs: queue, progress, stop and retry." } });
  drawWikiNav(document.querySelector(".hub-tabs"), "jobs");
  const load = startLoad({ label: "Loading the job queue" }); load.step("Loading the job queue (1 of 1)", 0, 1);
  try { S.jobs = (await hub("/api/jobs/queue?limit=50", { ttl: 0 })).jobs; load.done(); } catch (e) { S.err = e; load.fail(e); }
  draw(); schedule();
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); say("Error: " + e.message); });
