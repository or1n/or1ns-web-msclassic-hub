// The Wiki's two tabs, the same on every Wiki page: Items (which table: items, buffs, cash shop, crafting, NPC shops, skills)
// and Data (reference, data health, scanning, algorithms). The second row picks the table or page inside the tab.
//   import { drawWikiNav } from "./wiki-nav.mjs";  drawWikiNav(document.querySelector(".hub-tabs"), "items", onPick);
import { html, draw as render } from "/shared/js/view.mjs";
import { startLoad } from "/shared/js/loader.mjs";

// A link that leaves this page (Game, Data pages) is a full page load: warm it before the click (idle time and on hover/focus: the page and its module graph, so the
// ~100 small module requests do not queue after the click) and show the loader the moment it is clicked, with what is being opened.
const MODULE_OF = { "/wiki/game.html": "/wiki/js/game-page.mjs?v=1" };
const warmed = new Set();
function warm(href) {
  const path = href.split("#")[0]; if (!path.startsWith("/wiki/") || warmed.has(path) || path === location.pathname) return; warmed.add(path);
  const add = (rel, url) => { const l = document.createElement("link"); l.rel = rel; l.href = url; document.head.append(l); };
  add("prefetch", path); if (MODULE_OF[path]) add("modulepreload", MODULE_OF[path]);
}
function warmAll(nav, groups) {
  const go = () => groups.forEach((g) => g.parts.forEach((p) => { if (p.href && p.id === g.parts[0].id) warm(p.href); }));
  /** @type {any} */ (window).requestIdleCallback ? /** @type {any} */ (window).requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 1500);
}
/** @param {Event} e */
function leaving(e) {
  const a = /** @type {any} */ (e.target).closest?.("a[href]"); const me = /** @type {any} */ (e);
  if (!a || me.defaultPrevented || me.button || me.ctrlKey || me.metaKey || me.shiftKey || a.target === "_blank") return;
  const label = (a.textContent || "page").trim();
  const load = startLoad({ label: "Opening " + label }); load.step(`Opening ${label}: loading the page (1 of 2)`, 0, 2, "Then it reads its first rows from the hub");
  addEventListener("pageshow", () => load.done(), { once: true });   // back button (page restored from memory): never leave the loader up
}
const GROUPS = [
  { id: "items", label: "Items", icon: "▤", parts: [
    { id: "items", label: "Items" }, { id: "buffs", label: "Buffs" }, { id: "crates", label: "Cash shop" }, { id: "market", label: "Market" },
    { id: "crafting", label: "Crafting" }, { id: "shops", label: "NPC shops" }, { id: "skills", label: "Skills" }, { id: "questrewards", label: "Quest rewards" }, { id: "unavailable", label: "Unavailable" }] },
  { id: "game", label: "Game", icon: "◆", parts: [
    { id: "monsters", label: "Monsters", href: "/wiki/game.html#monsters" }, { id: "npcs", label: "NPCs", href: "/wiki/game.html#npcs" }, { id: "quests", label: "Quests", href: "/wiki/game.html#quests" },
    { id: "game-skills", label: "Skills", href: "/wiki/game.html#game-skills" }, { id: "maps", label: "Maps", href: "/wiki/game.html#maps" }, { id: "scrolls", label: "Scrolls", href: "/wiki/game.html#scrolls" },
    { id: "showcase", label: "Showcase", href: "/wiki/game.html#showcase" }, { id: "credit", label: "Game data", href: "/wiki/game.html#credit" }] },
  { id: "data", label: "Data", icon: "◔", parts: [
    { id: "reference", label: "Reference" }, { id: "health", label: "Data health" },
    { id: "wikidata", label: "Wiki data", href: "/wiki/wiki-data.html" }, { id: "formulas", label: "Formulas", href: "/wiki/formulas.html" }, { id: "scanning", label: "Scanning", href: "/wiki/data.html" }, { id: "nexon", label: "Nexon", href: "/wiki/nexon.html" }, { id: "jobs", label: "Jobs", href: "/wiki/jobs.html" }, { id: "captures", label: "Captures", href: "/wiki/captures.html" }, { id: "algorithms", label: "Algorithms", href: "/wiki/algorithms.html" }] },
];
export const groupOf = (part) => GROUPS.find((g) => g.parts.some((p) => p.id === part))?.id || "items";
const onIndex = () => location.pathname.replace(/\/index\.html$/, "/") === "/wiki/";
const hrefOf = (p) => p.href || "/wiki/#" + p.id;

/** Draws both rows. onPick(part) is called for parts that live on this page; the others are plain links. */
export function drawWikiNav(nav, current, onPick) {
  if (!nav) return;
  const g = GROUPS.find((x) => x.id === groupOf(current));
  const here = (p) => (p.href ? location.pathname === p.href.split("#")[0] : onIndex());
  render(GROUPS.map((x) => {
    const first = x.parts[0], on = x.id === g.id;
    return here(first) && !first.href
      ? html`<button class=${"tab" + (on ? " is-active" : "")} data-group=${x.id} data-icon=${x.icon} role="tab" aria-selected=${String(on)}>${x.label}</button>`
      : html`<a class=${"tab" + (on ? " is-active" : "")} href=${hrefOf(first)} data-icon=${x.icon} role="tab" aria-selected=${String(on)}>${x.label}</a>`;
  }), nav);
  let sub = nav.nextElementSibling?.classList.contains("wiki-sub") ? nav.nextElementSibling : null;
  if (!sub) { sub = document.createElement("div"); sub.className = "seg wiki-sub"; sub.setAttribute("role", "group"); nav.after(sub); }
  sub.setAttribute("aria-label", g.label === "Items" ? "Which table" : g.label === "Game" ? "Which game table" : "Which data page");
  render(g.parts.map((p) => here(p)
    ? html`<button type="button" class="seg__btn" data-part=${p.id} aria-pressed=${String(p.id === current)}>${p.label}</button>`
    : html`<a class=${"seg__btn" + (p.id === current ? " is-active" : "")} href=${hrefOf(p)} aria-current=${p.id === current ? "page" : "false"}>${p.label}</a>`), sub);
  if (!nav.dataset.warm) { nav.dataset.warm = "1"; warmAll(nav, GROUPS); for (const el of [nav, sub]) { el.addEventListener("pointerover", (e) => { const a = /** @type {any} */ (e.target).closest?.("a[href]"); if (a) warm(a.getAttribute("href")); }); el.addEventListener("focusin", (e) => { const a = /** @type {any} */ (e.target).closest?.("a[href]"); if (a) warm(a.getAttribute("href")); }); el.addEventListener("click", leaving); } }
  nav.onclick = (e) => { const b = e.target.closest("[data-group]"); if (b) onPick?.(GROUPS.find((x) => x.id === b.dataset.group).parts[0].id); };
  sub.onclick = (e) => { const b = e.target.closest("[data-part]"); if (b) onPick?.(b.dataset.part); };
}
