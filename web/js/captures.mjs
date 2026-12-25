import { drawWikiNav } from "./wiki-nav.mjs";
// Wiki Captures page (ROADMAP D8, B6): the bodies the hub refused from the extension, shown as text only. The hub removes scripts, handlers, cookies and
// tokens first; lit-html draws the rest as escaped text, so nothing in a capture can run. No iframe, no markup.
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { fmt } from "/shared/js/bento.mjs";
import { html, draw as paint } from "/shared/js/view.mjs";
import { tileView as tile } from "/shared/js/parts.mjs";
import { startLoad } from "/shared/js/loader.mjs";
import { createSeq } from "./web-logic.mjs";
import { skeletonTable, emptyState, errorBanner, freshnessBadge } from "/shared/js/data-states.mjs";

/** @param {string} s @returns {any} */
const $ = (s) => document.querySelector(s);
const S = { list: null, err: null, one: null, open: "", busy: "" };

async function loadList() {
  S.err = null;
  try { S.list = (await hub("/api/captures?limit=100", { ttl: 0 })).captures; } catch (e) { S.err = e; }
  draw();
}
const opened = createSeq();
async function openOne(name) {
  const mine = opened.next();
  S.open = name; S.busy = "one"; S.one = null; draw();
  let one = null, err = null;
  try { one = await hub("/api/captures/" + encodeURIComponent(name), { ttl: 0 }); } catch (e) { err = e; }
  if (!opened.current(mine)) return;   // another capture was picked meanwhile
  S.one = one; S.err = err; S.busy = ""; draw();
}
function listView() {
  if (S.err && !S.list) return errorBanner({ message: "The captures did not load", error: S.err, onRetry: loadList });
  if (!S.list) return skeletonTable({ rows: 5, cols: 3, label: "Loading captures" });
  if (!S.list.length) return emptyState({ kind: "none", what: "captures", hint: "The hub keeps a body here only when it refused it (wrong shape). Nothing was refused." });
  return html`<ul class="cap-list" aria-label="Captures, newest first">${S.list.map((c) => html`<li><button type="button" class="cap-item" aria-current=${String(c.name === S.open)} @click=${() => openOne(c.name)}>
    <span class="strong">${c.path || "(no path)"}</span> <span class="muted small">${fmt(c.size)} characters</span><br>
    <span class="small">${c.error || ""}</span> ${c.at ? freshnessBadge({ updatedAt: c.at, staleAfterMs: 7 * 864e5 }) : ""}</button></li>`)}</ul>`;
}
function oneView() {
  if (S.busy === "one") return skeletonTable({ rows: 3, cols: 1, label: "Loading the capture" });
  if (S.err && S.open) return errorBanner({ message: "The capture did not load", error: S.err, onRetry: () => openOne(S.open) });
  if (!S.one) return emptyState({ kind: "none", what: "capture selected", hint: "Pick one on the left." });
  const c = S.one;
  return html`<p class="small"><b>${c.path}</b> <span class="muted">${c.error}</span></p>
    <p class="small muted">Shown as text only: scripts, handlers, cookies and tokens were removed first${c.truncated ? "; cut at 100 KB" : ""}.</p>
    <pre class="cap-text" tabindex="0" aria-label="Capture text">${c.text}</pre>`;
}
function draw() {
  paint(html`${tile("1 · Refused bodies", listView(), { sub: "What the extension sent that did not pass the hub's shape check, newest first (the newest 200 are kept)." })}${tile("2 · The capture", oneView(), { sub: "Inert: plain text, never run, never rendered as a page." })}`, $("#page"));
  $("#status").textContent = S.list ? `${S.list.length} captures` : "";
}
async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", arrange: ["#page"], defaultNav: "left", defaultShape: "soft", footer: { about: "Refused extension bodies, shown as inert text." } });
  drawWikiNav(document.querySelector(".hub-tabs"), "captures");
  const load = startLoad({ label: "Loading captures" }); load.step("Loading captures (1 of 1)", 0, 1);
  try { S.list = (await hub("/api/captures?limit=100", { ttl: 0 })).captures; load.done(); } catch (e) { S.err = e; load.fail(e); }
  draw(); setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
