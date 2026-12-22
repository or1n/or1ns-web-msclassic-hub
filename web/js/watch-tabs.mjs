// Tab controller: Setup, Alerts, Vitals (the overlay, one host) and Profile (buff preset). Session controls and history live in the bar above every tab. The tab is kept in the URL hash.
// The page's older tab code (br-events.mjs) still shows and hides the four buff cards by its legacy names; this maps the new names on top of it.
// Old links keep working: #watch -> Preset; #overlay, #design -> Setup; #looks -> Vitals; #rules -> Alerts; #map, #readers, #hotkeys -> Setup; #sessions -> Setup with the History dialog open.
const TABS = [
  { id: "setup", legacy: "vitals", el: "tabOverlay", legacyEl: "tabVitals", label: "Setup" },
  { id: "alerts", legacy: "vitals", el: "tabAlerts", legacyEl: "tabVitals", label: "Alerts" },
  { id: "vitals", legacy: "vitals", el: "tabPanels", legacyEl: "tabVitals", label: "Vitals" },
  { id: "preset", legacy: "watch", el: "tabWatch", label: "Profile" },
];
const OVERLAY = ["setup", "alerts", "vitals"];
const ALIAS = { profile: "preset", buffs: "preset", watch: "preset", design: "setup", looks: "vitals", overlay: "setup", rules: "alerts", map: "setup", readers: "setup", hotkeys: "setup", sessions: "setup" };
const $ = (id) => document.getElementById(id);

/** @param {{ onShow?: (id: string) => void, onHistory?: () => void }} o */
export function initTabs({ onShow, onHistory } = {}) {
  let busy = false;
  function show(id) {
    const t = TABS.find((x) => x.id === id) || TABS[0];   // the legacy Readers anchor (#tabVitals) stays hidden in the page: br-events still clicks it to swap its cards
    if (!busy) { busy = true; $(t.legacyEl || t.el).click(); busy = false; }   // the legacy code swaps the buff cards
    $("overlayHost").hidden = !OVERLAY.includes(t.id);
    for (const x of TABS) { const a = $(x.el); if (!a) continue; a.setAttribute("aria-selected", String(x.id === t.id)); if (x.id === t.id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    history.replaceState(null, "", "#" + t.id);   // the legacy click above wrote its own name
    onShow?.(t.id);
  }
  for (const t of TABS) { const a = $(t.el); a.textContent = t.label; a.setAttribute("href", "#" + t.id); a.addEventListener("click", (e) => { if (busy) return; e.preventDefault(); show(t.id); }); }
  const h = location.hash.slice(1);
  show(ALIAS[h] || (TABS.some((x) => x.id === h) ? h : "setup"));
  if (h === "sessions") onHistory?.();
  addEventListener("hashchange", () => { const n = location.hash.slice(1); const id = ALIAS[n] || n; if (TABS.some((x) => x.id === id)) show(id); if (n === "sessions") onHistory?.(); });
  return { show };
}
