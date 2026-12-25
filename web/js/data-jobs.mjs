// Scanning page, launcher part (ROADMAP D8): start the NX Ledger and scroll jobs from here. Its own module and section, so the coverage table code stays apart.
import { hub } from "/shared/js/hub.mjs";
import { html, draw as paint } from "/shared/js/view.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { queueJob, fmtEta } from "./job-launch.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const JOBS = [
  { kind: "nx-history", label: "Backfill NX history", note: "per Cash item the daily prices since release that the ledger still lacks (cozy.markets history)" },
  { kind: "nx-snapshot", label: "NX snapshot now", note: "reads the whole Cash shop list and files today's price of every Cash item" },
  { kind: "chart-data", label: "Read item charts", note: "the chart on each cozy.markets item page the hub has no chart for yet (50 items per job, one page every few seconds)" },
  { kind: "scroll-data", label: "Scroll data", note: "every scroll's usual price and the live listings of the most traded ones, for the Scroll Lab" },
];
const S = { busy: "", note: "", err: null, last: null };

async function loadLast() {
  try { S.last = (await hub("/api/jobs/queue?limit=5", { ttl: 0 })).jobs.find((j) => JOBS.some((x) => x.kind === j.kind)) || null; } catch { S.last = null; }
  draw();
}
async function start(kind) {
  S.busy = kind; S.err = null; draw();
  try { await queueJob(kind, {}); S.note = "Queued: the site opened in a new tab and the extension runs it there."; } catch (e) { S.err = e; }
  S.busy = ""; await loadLast();
}
function draw() {
  const l = S.last;
  paint(tile("5 · NX Ledger and scroll jobs", html`
    ${S.err ? errorBanner({ message: "The job was not queued", error: S.err }) : ""}
    <div class="jb-row">${JOBS.map((j) => html`<button class="btn btn--sm" type="button" ?disabled=${!!S.busy} title=${j.note} @click=${() => start(j.kind)}>${S.busy === j.kind ? "Queuing…" : j.label}</button>`)}
      <a class="btn btn--ghost btn--sm" href="/wiki/jobs.html">All jobs, stop and retry</a></div>
    ${S.note ? html`<p class="small muted" role="status">${S.note}</p>` : ""}
    ${l ? html`<p class="small" role="status">Last: <b>${l.kind}</b> ${l.status}${l.pct != null ? html` <progress class="jb-bar" max="100" value=${l.pct} aria-label=${`${l.pct}% of ${l.kind}`}></progress> ${l.pct}%` : ""}${l.status === "running" && l.eta_s != null ? ` · about ${fmtEta(l.eta_s)} left` : ""} <span class="muted">${l.progress || ""}</span></p>` : ""}`,
  { sub: "Each opens cozy.markets in a new tab; the extension runs the job there. Progress, ETA, stop and retry are on the Jobs page." }), $("#launch"));
}
draw(); loadLast(); setInterval(() => { if (!document.hidden) loadLast(); }, 5000);
