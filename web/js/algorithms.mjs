import { drawWikiNav } from "./wiki-nav.mjs";
drawWikiNav(document.querySelector(".hub-tabs"), "algorithms");
// Wiki algorithms page: the Math and logic of every MSClassic app in one place. The text lives in hub/formulas/math/*.mjs and is the same one each app shows
// at its bottom; live values come from the hub, so the Wiki always shows what the apps really use.
import { initShell, loading } from "/shared/js/shell.mjs";
import { hub } from "/shared/js/hub.mjs";
import { tileView } from "/shared/js/parts.mjs";
import { html, render, fresh } from "/shared/js/view.mjs";
import { compassMath } from "/formulas/math/compass.mjs";
import { sinMath } from "/formulas/math/sin.mjs";
import { labMath } from "/formulas/math/lab.mjs";
import { nxMath } from "/formulas/math/nx.mjs";
import { potionsMath } from "/formulas/math/potions.mjs";

/** @param {string} s @param {ParentNode} [r] @returns {any} */
const $ = (s, r = document) => r.querySelector(s);
/** @type {[string, string, string, () => Promise<any>][]} */
const APPS = [
  ["compass", "Market", "Inflation, crate forecast, what to do with each item", async () => compassMath(await hub("/api/inflation", { ttl: 0 }))],
  ["lab", "Scroll Lab", "Scroll value, merching, hot ways, risk", async () => { let cal = null; try { cal = await hub("/api/market-calibration", { ttl: 600000 }); } catch { /* optional */ } return labMath(cal); }],
  ["sin", "Sin Builder", "Damage, upgrade ranking, whole-build search", async () => sinMath()],
  ["nx", "NX Portfolio", "Portfolio value, crate expected value, inflation line", async () => nxMath()],
  ["potions", "Potion Market", "Meso per HP and MP", async () => potionsMath()],
];

async function main() {
  /** @type {any} */ (window).__appLoading = true;
  await initShell({ appId: "wiki", defaultNav: "left", defaultShape: "soft", footer: { about: "The equations and rules every MSClassic app uses, written once in the hub." } });
  const seg = html`<div class="seg" role="tablist" aria-label="App">${APPS.map(([k, n], i) => html`<button type="button" role="tab" class=${"seg__btn" + (i === 0 ? " is-active" : "")} data-app=${k}>${n}</button>`)}</div>`;
  fresh(tileView("Algorithms by app", html`${seg}<p id="app-sub" class="small muted"></p><div id="app-math"></div>`, { sub: "Written in hub/formulas (maths with tests) and hub/formulas/math (the text shown here and at the bottom of each app)." }), $("#page"));
  const show = async (k) => {
    const a = APPS.find((x) => x[0] === k), box = $("#app-math"); $("#app-sub").textContent = a[2]; render(html`<p class="muted small">Loading…</p>`, box);
    try { render(await a[3](), box); } catch (e) { render(html`<p class="empty">Could not load: ${e.message}</p>`, box); }
    document.querySelectorAll("[data-app]").forEach((b) => { const on = /** @type {any} */ (b).dataset.app === k; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", String(on)); });
    try { history.replaceState(null, "", "#" + k); } catch { /* ignore */ }
  };
  $("#page").addEventListener("click", (e) => { const b = /** @type {any} */ (e.target).closest("[data-app]"); if (b) show(b.dataset.app); });
  await show(APPS.some((a) => "#" + a[0] === location.hash) ? location.hash.slice(1) : "compass");
  setTimeout(() => loading.done(), 80);
}
main().catch((e) => { loading.done(); console.error(e); $("#status").textContent = "Error: " + e.message; });
