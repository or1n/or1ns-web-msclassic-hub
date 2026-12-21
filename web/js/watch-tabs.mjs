// Tab controller (M2): Buff watch, Overlay (HP/MP/EXP areas and the map), Alerts, Sessions, Visual design. The tab is kept in the URL hash.
// The page's older tab code (br-events.mjs) still shows and hides the cards by its legacy names; this maps the new names on top of it.
const TABS = [
  { id: "buffs", legacy: "watch", el: "tabWatch", label: "Buff watch" },
  { id: "overlay", legacy: "vitals", el: "tabVitals", label: "Overlay" },
  { id: "alerts", legacy: "rules", el: "tabRules", label: "Alerts" },
  { id: "sessions", legacy: "map", el: "tabMap", label: "Sessions" },
  { id: "design", legacy: "design", el: "tabDesign", label: "Visual design" },
];
const ALIAS = { watch: "buffs", vitals: "overlay", rules: "alerts", map: "overlay" };
const $ = (id) => document.getElementById(id);

/** @param {{ onShow?: (id: string) => void }} o */
export function initTabs({ onShow } = {}) {
  let busy = false;
  const hosts = { sessions: $("sessionsHost"), layout: $("layoutHost"), alerts: $("alertsHost"), hotkeys: $("hotkeysHost") };
  function show(id, push) {
    const t = TABS.find((x) => x.id === id) || TABS[0];
    if (!busy) { busy = true; $(t.el).click(); busy = false; }   // the legacy code swaps the cards
    // the legacy "map" tab is the Sessions slot: it showed mapHost, which belongs to Overlay
    $("mapHost").hidden = t.id !== "overlay";
    hosts.sessions.hidden = t.id !== "sessions";
    hosts.alerts.hidden = t.id !== "alerts";
    hosts.hotkeys.hidden = t.id !== "alerts";
    hosts.layout.hidden = t.id !== "design";
    for (const x of TABS) { const a = $(x.el); a.setAttribute("aria-selected", String(x.id === t.id)); if (x.id === t.id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    history.replaceState(null, "", "#" + t.id);   // the legacy click above wrote its own name
    onShow?.(t.id);
  }
  for (const t of TABS) { const a = $(t.el); a.textContent = t.label; a.setAttribute("href", "#" + t.id); a.addEventListener("click", (e) => { if (busy) return; e.preventDefault(); show(t.id); }); }
  const h = location.hash.slice(1);
  show(ALIAS[h] || (TABS.some((x) => x.id === h) ? h : "buffs"), false);
  addEventListener("hashchange", () => { const n = location.hash.slice(1); const id = ALIAS[n] || n; if (TABS.some((x) => x.id === id)) show(id, false); });
  return { show };
}
