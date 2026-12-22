// Tab controller: Buffs, Vitals (HP, MP and EXP areas, the HP/MP alerts and their layout, rules, shortcuts, the map) and Sessions. The tab is kept in the URL hash.
// The page's older tab code (br-events.mjs) still shows and hides the four buff cards by its legacy names; this maps the new names on top of it.
// Old links keep working: #watch, #design -> Buffs; #overlay, #alerts, #rules, #map -> Vitals.
const TABS = [
  { id: "buffs", legacy: "watch", el: "tabWatch", label: "Buffs" },
  { id: "vitals", legacy: "vitals", el: "tabVitals", label: "Vitals" },
  { id: "sessions", legacy: "map", el: "tabMap", label: "Sessions" },
];
const ALIAS = { watch: "buffs", design: "buffs", overlay: "vitals", alerts: "vitals", rules: "vitals", map: "vitals" };
const $ = (id) => document.getElementById(id);
const VITALS_HOSTS = ["vitalsHost", "overlayPartsHost", "alertsHost", "vitalsLayoutHost", "rulesHost", "hotkeysHost", "mapHost"];
const BUFFS_HOSTS = ["layoutHost", "cDesign"];

/** @param {{ onShow?: (id: string) => void }} o */
export function initTabs({ onShow } = {}) {
  let busy = false;
  function show(id) {
    const t = TABS.find((x) => x.id === id) || TABS[0];
    if (!busy) { busy = true; $(t.el).click(); busy = false; }   // the legacy code swaps the buff cards
    for (const h of VITALS_HOSTS) $(h).hidden = t.id !== "vitals";
    for (const h of BUFFS_HOSTS) $(h).hidden = t.id !== "buffs";
    $("sessionsHost").hidden = t.id !== "sessions";
    for (const x of TABS) { const a = $(x.el); a.setAttribute("aria-selected", String(x.id === t.id)); if (x.id === t.id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    history.replaceState(null, "", "#" + t.id);   // the legacy click above wrote its own name
    onShow?.(t.id);
  }
  for (const t of TABS) { const a = $(t.el); a.textContent = t.label; a.setAttribute("href", "#" + t.id); a.addEventListener("click", (e) => { if (busy) return; e.preventDefault(); show(t.id); }); }
  const h = location.hash.slice(1);
  show(ALIAS[h] || (TABS.some((x) => x.id === h) ? h : "buffs"));
  addEventListener("hashchange", () => { const n = location.hash.slice(1); const id = ALIAS[n] || n; if (TABS.some((x) => x.id === id)) show(id); });
  return { show };
}
