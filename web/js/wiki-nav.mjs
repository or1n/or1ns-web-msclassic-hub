// The Wiki's two tabs, the same on every Wiki page: Items (which table: items, buffs, cash shop, crafting, NPC shops, skills)
// and Data (reference, data health, scanning, algorithms). The second row picks the table or page inside the tab.
//   import { drawWikiNav } from "./wiki-nav.mjs";  drawWikiNav(document.querySelector(".hub-tabs"), "items", onPick);
import { html, draw as render } from "/shared/js/view.mjs";
const GROUPS = [
  { id: "items", label: "Items", icon: "▤", parts: [
    { id: "items", label: "Items" }, { id: "buffs", label: "Buffs" }, { id: "crates", label: "Cash shop" }, { id: "market", label: "Market" },
    { id: "crafting", label: "Crafting" }, { id: "shops", label: "NPC shops" }, { id: "skills", label: "Skills" }, { id: "unavailable", label: "Unavailable" }] },
  { id: "game", label: "Game", icon: "◆", parts: [
    { id: "monsters", label: "Monsters", href: "/hub/game.html#monsters" }, { id: "npcs", label: "NPCs", href: "/hub/game.html#npcs" }, { id: "quests", label: "Quests", href: "/hub/game.html#quests" },
    { id: "game-skills", label: "Skills", href: "/hub/game.html#game-skills" }, { id: "maps", label: "Maps", href: "/hub/game.html#maps" }, { id: "scrolls", label: "Scrolls", href: "/hub/game.html#scrolls" },
    { id: "showcase", label: "Showcase", href: "/hub/game.html#showcase" }, { id: "credit", label: "Game data", href: "/hub/game.html#credit" }] },
  { id: "data", label: "Data", icon: "◔", parts: [
    { id: "reference", label: "Reference" }, { id: "health", label: "Data health" },
    { id: "wikidata", label: "Wiki data", href: "/hub/wiki-data.html" }, { id: "scanning", label: "Scanning", href: "/hub/data.html" }, { id: "nexon", label: "Nexon", href: "/hub/nexon.html" }, { id: "jobs", label: "Jobs", href: "/hub/jobs.html" }, { id: "captures", label: "Captures", href: "/hub/captures.html" }, { id: "algorithms", label: "Algorithms", href: "/hub/algorithms.html" }] },
];
export const groupOf = (part) => GROUPS.find((g) => g.parts.some((p) => p.id === part))?.id || "items";
const onIndex = () => location.pathname.replace(/\/index\.html$/, "/") === "/hub/";
const hrefOf = (p) => p.href || "/hub/#" + p.id;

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
  nav.onclick = (e) => { const b = e.target.closest("[data-group]"); if (b) onPick?.(GROUPS.find((x) => x.id === b.dataset.group).parts[0].id); };
  sub.onclick = (e) => { const b = e.target.closest("[data-part]"); if (b) onPick?.(b.dataset.part); };
}
