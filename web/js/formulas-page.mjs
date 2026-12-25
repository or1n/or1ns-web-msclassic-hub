// The formula page: the hub serves every OSMS formula (/api/wiki/osms) and works each result (/api/wiki/osms/calc); this page only asks and draws.
import { startLoad } from "/shared/js/loader.mjs";
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { tileView } from "/shared/js/parts.mjs";
import { errorBanner } from "/shared/js/data-states.mjs";
import { formulaCard, setLeaf } from "/shared/js/formula-card.mjs";
import { sourceCredit } from "/shared/js/source-credit.mjs";
import { html, draw as paint, nothing } from "/shared/js/view.mjs";
import { createSeq } from "./web-logic.mjs";
import { drawWikiNav } from "./wiki-nav.mjs";

/** @type {{ data: any, section: string, err: any }} */
const S = { data: null, section: "", err: null };
/** Per formula: what was typed, the hub's answer and the request in flight. @type {Map<string, any>} */
const F = new Map();
const state = (f) => { let s = F.get(f.id); if (!s) F.set(f.id, (s = { values: structuredClone(f.inputs), result: f.example.output, error: null, busy: false, seq: createSeq(), timer: 0 })); return s; };
const title = (id) => id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

function draw() {
  const d = S.data, page = document.querySelector("#page");
  if (!page) return;
  if (!d) return void paint(S.err ? errorBanner({ message: "Could not load the formulas", error: S.err, onRetry: load }) : html`<p class="muted">Loading the formulas from the hub…</p>`, /** @type {any} */ (page));
  const sections = [...new Set(d.formulas.map((f) => f.section))];
  paint(html`
    <div class="seg" role="group" aria-label="Which formulas">${sections.map((s) => html`<button type="button" class="seg__btn" data-section=${s} aria-pressed=${String(s === S.section)}>${title(s)}</button>`)}</div>
    <p>${sourceCredit({ name: "OSMS Data Explorer", url: d.source }, ", CC BY 4.0, reverse engineered by @Slash and @ohmi. " + d.note)}</p>
    <div class="bento-grid">${d.formulas.filter((f) => f.section === S.section).map((f) => {
      const s = state(f);
      return tileView(f.name, formulaCard({ formula: f, values: s.values, result: s.result, error: s.error, busy: s.busy, options: f.options }), { sub: title(f.section) });
    })}</div>
    ${S.err ? errorBanner({ message: "Could not load the formulas", error: S.err, onRetry: load }) : nothing}`, /** @type {any} */ (page));
}

async function calc(f) {
  const s = state(f), mine = s.seq.next();
  s.busy = true; draw();
  let result = null, error = null;
  try { result = (await hub(`/api/wiki/osms/calc?${new URLSearchParams({ id: f.id, input: JSON.stringify(s.values) })}`, { ttl: 0 })).result; }
  catch (e) { error = /** @type {Error} */ (e).message; }
  if (!s.seq.current(mine)) return;   // a newer value was typed meanwhile
  Object.assign(s, { result, error, busy: false }); draw();
}

document.addEventListener("input", (e) => {
  const t = /** @type {any} */ (e.target), id = t.dataset?.formula, f = id && S.data.formulas.find((x) => x.id === id);
  if (!f) return;
  const s = state(f), path = t.dataset.path;
  const value = t.type === "checkbox" ? t.checked : t.type === "number" ? (t.value === "" ? NaN : Number(t.value)) : t.value;
  clearTimeout(s.timer);
  if (typeof value === "number" && !Number.isFinite(value)) { s.seq.next(); Object.assign(s, { error: path + ": type a number", busy: false }); draw(); return; }
  s.values = setLeaf(s.values, path, value);
  s.timer = setTimeout(() => calc(f), 200);
});
document.addEventListener("click", (e) => {
  const b = /** @type {any} */ (e.target).closest("[data-section]");
  if (b) { S.section = b.dataset.section; history.replaceState(null, "", "#" + S.section); draw(); }
});

async function load() {
  S.err = null; draw();
  try {
    S.data = await hub("/api/wiki/osms", { ttl: 0 });
    const h = location.hash.slice(1);
    S.section = S.data.formulas.some((f) => f.section === h) ? h : S.data.formulas[0]?.section ?? "";
  } catch (e) { S.err = e; }
  draw();
}

async function main() {
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "MapleStory Classic formulas, worked by the hub.", sources: [{ name: "OSMS Data Explorer", url: "https://osmsdataexplorer.com/#formulas", used: "Formulas, CC BY 4.0, reverse engineered by @Slash and @ohmi" }] } });
  drawWikiNav(document.querySelector(".hub-tabs"), "formulas");
  const l = startLoad({ label: "Loading the formulas" }); l.step("Reading the formulas from the hub", 0, 1);
  await load();
  if (S.err) l.fail(S.err); else l.done();
  loading.done();
}
main();
