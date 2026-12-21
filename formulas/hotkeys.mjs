// Shortcuts (Maple Watch M13): the actions that have a key, their defaults, and the pure parsing of key combos like "Ctrl+Shift+R".
// A combo is zero or more modifiers (Ctrl, Shift, Alt) plus one key; the same text is parsed by the page, the hub and MWatch.
export const ACTIONS = [
  { id: "reset", label: "Reset session counters", def: "Ctrl+Shift+R" },
  { id: "pause", label: "Pause or resume the session", def: "Ctrl+Shift+P" },
  { id: "panic", label: "Panic: switch key sending off", def: "Ctrl+Shift+Pause" },
];
export const DEFAULTS = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def]));
const MODS = ["Ctrl", "Shift", "Alt"];
const NAMED = ["Space", "Enter", "Tab", "Pause", "Insert", "Delete", "Home", "End", "PageUp", "PageDown", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "ScrollLock", "Backspace"];
// combos the system or the browser own: refused so a shortcut never breaks copy, paste, task switching or the like
const RESERVED = new Set(["Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+Y", "Ctrl+A", "Ctrl+S", "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+P", "Ctrl+R", "Ctrl+F", "Alt+F4", "Alt+Tab", "Ctrl+Alt+Delete", "Ctrl+Shift+Escape", "Ctrl+Escape", "F5", "F11", "F12"]);

/** Parse a combo; { ok, mods:[…], key } or { ok:false, error }. Case-insensitive, any order of modifiers. */
export function parseCombo(text) {
  const parts = String(text ?? "").split("+").map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 4) return { ok: false, error: "Empty or too long" };
  const mods = new Set(); let key = "";
  for (const raw of parts) {
    const p = raw.toLowerCase(), m = p === "control" ? "Ctrl" : MODS.find((x) => x.toLowerCase() === p);
    if (m) { mods.add(m); continue; }
    if (key) return { ok: false, error: "Only one key besides Ctrl, Shift and Alt" };
    const named = NAMED.find((n) => n.toLowerCase() === p);
    if (named) key = named;
    else if (/^[a-z0-9]$/.test(p)) key = p.toUpperCase();
    else if (/^f([1-9]|1\d|2[0-4])$/.test(p)) key = p.toUpperCase();
    else return { ok: false, error: `Unknown key "${raw.slice(0, 20)}"` };
  }
  if (!key) return { ok: false, error: "Needs a key, not only Ctrl, Shift or Alt" };
  return { ok: true, mods: MODS.filter((x) => mods.has(x)), key };
}
/** The canonical text of a combo ("ctrl+shift+r" -> "Ctrl+Shift+R"), or "" when it does not parse. */
export function normaliseCombo(text) { const r = parseCombo(text); return r.ok ? [...r.mods, r.key].join("+") : ""; }
/** A combo needs a modifier unless it is a function key or a named key (a bare letter would fire while typing). */
export function reservedReason(text) {
  const r = parseCombo(text); if (!r.ok) return r.error;
  const n = normaliseCombo(text);
  if (RESERVED.has(n)) return `${n} is used by the system or the browser`;
  if (!r.mods.length && /^[A-Z0-9]$/.test(r.key)) return "A letter or digit alone needs Ctrl, Shift or Alt";
  return "";
}
/** Groups of actions that share one combo: [[ids…], …]. */
export function clashes(cfg) {
  const by = new Map();
  for (const [id, v] of Object.entries(cfg || {})) { const n = normaliseCombo(v); if (n) by.set(n, [...(by.get(n) || []), id]); }
  return [...by.values()].filter((g) => g.length > 1);
}
/** A complete config from any input: known actions only, valid and allowed combos, defaults for anything unset or bad. */
export function normaliseHotkeys(raw) {
  const out = {}, r = raw && typeof raw === "object" ? raw : {};
  for (const a of ACTIONS) { const n = normaliseCombo(r[a.id]); out[a.id] = n && !reservedReason(n) ? n : a.def; }
  return out;
}
/** Check a body for saving: { ok, cfg } or { ok:false, error } (unknown action, bad or reserved combo, clash). Missing actions get the default. */
export function validateHotkeys(raw) {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Send { reset, pause, panic }" };
  const cfg = { ...DEFAULTS };
  for (const [id, v] of Object.entries(raw)) {
    if (!ACTIONS.some((a) => a.id === id)) return { ok: false, error: `Unknown action "${String(id).slice(0, 20)}"` };
    const n = normaliseCombo(v); if (!n) return { ok: false, error: `${id}: ${parseCombo(v).error || "bad key"}` };
    const why = reservedReason(n); if (why) return { ok: false, error: `${id}: ${why}` };
    cfg[id] = n;
  }
  const c = clashes(cfg); if (c.length) return { ok: false, error: `Two actions share one key: ${c[0].join(", ")}` };
  return { ok: true, cfg };
}
