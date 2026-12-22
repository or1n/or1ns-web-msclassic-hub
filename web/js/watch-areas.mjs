// The names of the watched areas, in ONE place (page, status line, docs, MWatch via formulas/watch-area-names.json). Pure.
export const WATCH_AREAS = [
  { id: "buff", name: "Buff watch area", group: "buff", tone: "accent", editable: true, how: "You set it: drag the dashed box or use the Screen section." },
  { id: "vitals", name: "Vitals watch area", group: "vitals", tone: "info", editable: false, how: "Found by the reader (the status bar with HP, MP, EXP and level)." },
  { id: "hp", name: "HP watch area", group: "vitals", tone: "hp", editable: false, how: "Found by the reader inside the vitals area." },
  { id: "mp", name: "MP watch area", group: "vitals", tone: "mp", editable: false, how: "Found by the reader inside the vitals area." },
  { id: "exp", name: "EXP watch area", group: "vitals", tone: "exp", editable: false, how: "Found by the reader inside the vitals area." },
  { id: "map", name: "Map watch area", group: "map", tone: "map", editable: false, how: "The map name crop of the minimap, found by the map reader." },
];
export const areaById = (id) => WATCH_AREAS.find((a) => a.id === id) || null;
/** A last-read record (kind hp/mp/exp/level/map/buff) to the area it belongs to. */
export const areaIdOfKind = (kind) => (kind === "level" ? "vitals" : kind === "buff" ? "buff" : areaById(kind) ? kind : null);
/** The label drawn on a box: the area name, then the value read. */
export const areaLabel = (id, valueText = "") => `${areaById(id)?.name ?? id}${valueText ? `: ${valueText}` : ""}`;
const LAYOUT = { open: "open panel", closed: "closed bar", none: "no minimap (counts as closed)" };
/** What the map reader sees, in words: the open panel, the closed bar, or no minimap (which counts as the closed state). */
export const layoutWord = (l) => LAYOUT[l] || LAYOUT.none;
