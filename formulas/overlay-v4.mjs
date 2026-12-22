// Overlay document v4 (docs/OVERLAY-UX.md section 12): groups of elements (alerts and panels), watch areas, parts, fx. Pure, no I/O.
//   normalizeV4(raw) -> complete, clamped v4 document (unknown keys dropped)    validateV4(raw) -> { ok, errors[] } strict check for posts
// Migration v3 -> v4 and the v3/v2 writers live in overlay-v4-migrate.mjs. Words (Alert / Panel / element): overlay-words.json.
import { ANCHORS, FONTS, BAR_STYLES, FLOWS, COND_SOURCES, COND_OPS, READOUT_STATS, textSize, TEXT_SIZE_MIN, TEXT_SIZE_MAX, V3_MAX_TEXT } from "./overlay-v3.mjs";
import { normalizeLook, upgradeLookValue, LOOK_KEYS } from "./vitals-look.mjs";
import { showFrom, mirrors, SHOW_KEYS, DETAIL_ROWS, BUFFS_ATTACH, PANEL_ORDER } from "./overlay-v4-panel.mjs";
export { SHOW_KEYS, DETAIL_ROWS, BUFFS_ATTACH, PANEL_ORDER };
export { ANCHORS };
export const V4_MAX_ELEMENTS = 64, V4_MAX_GROUPS = 16, V4_MAX_ONLY = 2, V4_MAX_BYTES = 256 * 1024, V4_LEGACY_MAX = 8 * 1024;
export const ELEMENT_KINDS = ["alert", "panel"];
export const CONTENTS = ["exp-bar", "hp-bar", "mp-bar", "bars", "info", "buffs"];
export const INFO_ROWS = ["perhour", "gained", "levelups", "ttl", "left", "session", "map"];
export const ATTACH_BUFFS = ["off", "above", "below", "alone-top"];
export const GROUP_MODES = ["individual", "merged"];
export const AREA_NAMES = ["buff", "vitals", "hp", "mp", "exp", "map"];
export const AREA_MODES = ["auto", "pinned"];
export const ALERT_SOURCES = ["buff", "hp", "mp", "exp"];
export const ALERT_WHEN = { buff: ["ends", "active", "missing-for"], hp: ["below", "above", "changes"], mp: ["below", "above", "changes"], exp: ["level-up", "perHour-below", "ttl-below", "left-below"] };
export const KEY_STYLES = ["keycap", "plain", "bracket"], ICON_BORDERS = ["none", "thin", "buff-frame"], EDGES = ["none", "outline", "shadow"];
export const ANIM_START = ["none", "fade", "slide", "pop"], ANIM_MAIN = ["none", "bob", "pulse", "blink", "shake", "slide"], ANIM_FINISH = ["none", "fade", "slide", "shrink"];
export const EXP_FIELDS = ["pct", "perHour", "ttlSecs", "left"];
export const AREA_DEFAULTS = {
  buff: { x: 0, y: 0, w: 100, h: 100 }, vitals: { x: 30, y: 88, w: 40, h: 12 }, hp: { x: 30, y: 92, w: 10, h: 6 },
  mp: { x: 42, y: 92, w: 10, h: 6 }, exp: { x: 30, y: 88, w: 40, h: 3 }, map: { x: 0, y: 0, w: 30, h: 8 },
};
const ID_RE = /^[a-z0-9-]{1,32}$/, COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FPS_DEFAULT = 0; // 0 = automatic; manual 10 to 30 (same as overlay-config clampFps)

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v, min, max, def) => { const n = Number(v); return v === null || v === "" || v === undefined || typeof v === "boolean" || !Number.isFinite(n) ? def : Math.min(max, Math.max(min, n)); };
const int = (v, min, max, def) => Math.round(num(v, min, max, def));
const pick = (v, list, def) => (list.includes(v) ? v : def);
const str = (v, max, def = "") => (typeof v === "string" ? v.slice(0, max) : def);
const color = (v, def) => (typeof v === "string" && COLOR_RE.test(v) ? v.toLowerCase() : def);
const bool = (v, def) => (typeof v === "boolean" ? v : def);
const r2 = (n) => Math.round(n * 100) / 100;

const place = (p, def = {}) => { const i = isObj(p) ? p : {}; return { anchor: pick(i.anchor, ANCHORS, def.anchor ?? "top-right"), dx: num(i.dx, -100, 100, def.dx ?? 0), dy: num(i.dy, -100, 100, def.dy ?? 0) }; };
const partPlace = (i, def) => ({ at: pick(i.at, ANCHORS, def.at), ox: num(i.ox, -500, 500, def.ox ?? 0), oy: num(i.oy, -500, 500, def.oy ?? 0) });

export function normalizeFx(f) {
  const i = isObj(f) ? f : {}, g = isObj(i.glow) ? i.glow : {}, o = isObj(i.outline) ? i.outline : {}, a = isObj(i.anim) ? i.anim : {};
  const s = isObj(a.start) ? a.start : {}, m = isObj(a.main) ? a.main : {}, e = isObj(a.finish) ? a.finish : {};
  return {
    glow: { on: bool(g.on, false), color: color(g.color, "#ffd84a"), strength: num(g.strength, 0, 100, 50) },
    outline: { on: bool(o.on, false), color: color(o.color, "#000000"), width: num(o.width, 0, 20, 2) },
    opacity: num(i.opacity, 0, 1, 1),
    anim: {
      start: { kind: pick(s.kind, ANIM_START, "none"), ms: int(s.ms, 0, 5000, 200) },
      main: { kind: pick(m.kind, ANIM_MAIN, "none"), speed: num(m.speed, 0.1, 10, 1), intensity: num(m.intensity, 0, 100, 50) },
      finish: { kind: pick(e.kind, ANIM_FINISH, "none"), ms: int(e.ms, 0, 5000, 200) },
    },
  };
}

function normalizeParts(p, kind) {
  const i = isObj(p) ? p : {}, out = {};
  if (isObj(i.icon)) { const c = i.icon; out.icon = { on: bool(c.on, true), size: num(c.size, 0.5, 50, 4), border: pick(c.border, ICON_BORDERS, "none"), opacity: num(c.opacity, 0, 1, 1), ...partPlace(c, { at: "middle-center" }) }; }
  if (isObj(i.key)) { const c = i.key; out.key = { on: bool(c.on, true), size: c.size === "auto" ? "auto" : num(c.size, 5, 300, 45), match: bool(c.match, false), style: pick(c.style, KEY_STYLES, "keycap"), color: color(c.color, "#ffffff"), ...partPlace(c, { at: "bottom-right" }) }; }
  if (isObj(i.text)) {
    const c = i.text;
    out.text = { on: bool(c.on, true), str: str(c.str, V3_MAX_TEXT, kind === "alert" ? "{buff} {key}" : ""), font: pick(c.font, [...FONTS, "maple-game", "game"], "system"), size: textSize(c.size), color: color(c.color, "#ffffff"), weight: int(c.weight, 100, 900, 700), edge: pick(c.edge, EDGES, "outline"), edgeColor: color(c.edgeColor, "#000000"), ...partPlace(c, { at: "bottom-center" }) };
  }
  if (isObj(i.bar)) { const c = i.bar; out.bar = { on: bool(c.on, true), stat: pick(c.stat, READOUT_STATS, "hp"), style: pick(c.style, BAR_STYLES, "game"), w: c.w === "auto" || c.w === undefined ? "auto" : num(c.w, 0.5, 100, "auto"), h: c.h === "auto" || c.h === undefined ? "auto" : num(c.h, 0.5, 100, "auto"), showPercent: bool(c.showPercent, true), showValues: bool(c.showValues, false), backdrop: pick(c.backdrop, ["game", "none"], "game"), ...(isObj(c.look) ? { look: normalizeLook(c.look) } : {}) }; }
  return out;
}

function normalizeTrigger(t) {
  const i = isObj(t) ? t : {}, source = pick(i.source, ALERT_SOURCES, "buff"), when = pick(i.when, ALERT_WHEN[source], ALERT_WHEN[source][0]), out = { source, when };
  if (source === "buff") { out.buffId = i.buffId === "any" || i.buffId === undefined ? "any" : int(i.buffId, 0, 99999999, "any"); out.secs = num(i.secs, 0, 3600, 0); }
  if (source === "hp" || source === "mp") { out.pct = num(i.pct, 0, 100, 30); out.hyst = num(i.hyst, 0, 50, 2); }
  if (source === "exp") out.value = num(i.value, 0, 1e12, 0);
  return out;
}

function normalizeOnly(c) {
  const i = isObj(c) ? c : {}, source = pick(i.source, COND_SOURCES, "hp"), out = { source, op: pick(i.op, COND_OPS, source === "map" || source === "session" ? "is" : "<") };
  out.value = typeof i.value === "string" ? str(i.value, 80) : num(i.value, -1e12, 1e12, 0);
  if (source === "buff") { out.op = pick(i.op, ["active", "missing"], "active"); out.value = typeof i.value === "string" ? str(i.value, 32) : int(i.value, 0, 99999999, 0); }
  if (source === "exp") out.field = pick(i.field, EXP_FIELDS, "pct");
  return out;
}

export function normalizeElement(a, index = 0) {
  const i = isObj(a) ? a : {}, kind = pick(i.kind, ELEMENT_KINDS, "alert");
  const out = {
    id: typeof i.id === "string" && ID_RE.test(i.id) ? i.id : `element-${index + 1}`, name: str(i.name, 40, "Element"), on: bool(i.on, true),
    group: typeof i.group === "string" && ID_RE.test(i.group) ? i.group : kind === "alert" ? "alerts" : "vitals", kind,
    place: place(i.place), scale: num(i.scale, 0.1, 10, 1), parts: normalizeParts(i.parts, kind), fx: normalizeFx(i.fx),
  };
  if (kind === "alert") {
    out.trigger = normalizeTrigger(i.trigger);
    out.only = (Array.isArray(i.only) ? i.only : []).slice(0, V4_MAX_ONLY).map(normalizeOnly);
    out.holdMs = int(i.holdMs, 0, 600000, 0);
    const r = isObj(i.repeat) ? i.repeat : {};
    out.repeat = { everyMs: int(r.everyMs, 0, 600000, 0), sound: bool(r.sound, false), volume: num(r.volume, 0, 100, 80) };
  } else {
    // ONE configurable panel: show { hp, mp, exp, details, map, buffs }, details (rows), buffsAttach, order. content / info / attach stay as derived mirrors.
    const sf = showFrom(i), m = mirrors(sf, bool(i.info?.labels, true));
    Object.assign(out, { show: sf.show, details: sf.details, buffsAttach: sf.buffsAttach, order: sf.order, content: m.content, info: m.info, attach: m.attach });
    out.look = normalizeLook(i.look); // the vitals panel look (frame, outline, gradient, label / value / percent places, sizes); absent or invalid = the game look
  }
  return out;
}

export function normalizeGroup(g, index = 0) {
  const i = isObj(g) ? g : {};
  return { id: typeof i.id === "string" && ID_RE.test(i.id) ? i.id : `group-${index + 1}`, name: str(i.name, 40, "Group"), mode: pick(i.mode, GROUP_MODES, "individual"), place: place(i.place), flow: pick(i.flow, FLOWS, "row"), gap: num(i.gap, 0, 50, 1), rows: int(i.rows, 1, 12, 1) };
}

const area = (a, def) => { const i = isObj(a) ? a : {}; return { x: r2(num(i.x, 0, 100, def.x)), y: r2(num(i.y, 0, 100, def.y)), w: r2(num(i.w, 0, 100, def.w)), h: r2(num(i.h, 0, 100, def.h)), mode: pick(i.mode, AREA_MODES, "auto"), lock: bool(i.lock, false) }; };

export function normalizeV4(raw) {
  const i = isObj(raw) ? raw : {}, ref = isObj(i.screen?.ref) ? i.screen.ref : {}, w = isObj(i.watch) ? i.watch : {}, ar = isObj(w.areas) ? w.areas : {};
  const areas = {}; for (const n of AREA_NAMES) areas[n] = area(ar[n], AREA_DEFAULTS[n]);
  const gseen = new Set(), groups = (Array.isArray(i.groups) ? i.groups : []).slice(0, V4_MAX_GROUPS).map((g, n) => normalizeGroup(g, n)).filter((g) => !gseen.has(g.id) && gseen.add(g.id));
  for (const [id, name, mode] of [["alerts", "Alerts", "individual"], ["vitals", "Vitals", "merged"]]) if (!gseen.has(id) && groups.length < V4_MAX_GROUPS) { groups.push(normalizeGroup({ id, name, mode, place: id === "vitals" ? { anchor: "bottom-center", dx: 0, dy: 0 } : { anchor: "top-right" } })); gseen.add(id); }
  const seen = new Set(), elements = (Array.isArray(i.elements) ? i.elements : []).slice(0, V4_MAX_ELEMENTS).map((a, n) => {
    const x = normalizeElement(a, n);
    if (seen.has(x.id)) { let k = n + 1; while (seen.has(`element-${k}`)) k++; x.id = `element-${k}`; }
    if (!gseen.has(x.group)) x.group = x.kind === "alert" ? "alerts" : "vitals";
    seen.add(x.id); return x;
  });
  const out = {
    v: 4, rev: int(i.rev, 0, 1e9, 0), updated_at: typeof i.updated_at === "string" ? i.updated_at : null,
    parseFps: (() => { const n = Number(i.parseFps); return i.parseFps === null || i.parseFps === "" || i.parseFps === undefined || !Number.isFinite(n) || n < 10 ? FPS_DEFAULT : Math.min(30, Math.round(n)); })(),
    screen: { ref: { w: int(ref.w, 320, 7680, 1920), h: int(ref.h, 240, 4320, 1080) } },
    watch: { areas, iconPx: int(w.iconPx, 8, 128, 32) },
    groups, elements,
    design: isObj(i.design) ? i.design : null, parts: { buffs: { on: bool(i.parts?.buffs?.on, true) } },
  };
  const legacy = isObj(i.legacy) ? i.legacy : {};
  if (Object.keys(legacy).length && JSON.stringify(legacy).length < V4_LEGACY_MAX) out.legacy = legacy;
  return out;
}

const KEYS = {
  doc: ["v", "rev", "updated_at", "parseFps", "screen", "watch", "groups", "elements", "design", "parts", "legacy"],
  group: ["id", "name", "mode", "place", "flow", "gap", "rows"], place: ["anchor", "dx", "dy"],
  element: ["id", "name", "on", "group", "kind", "trigger", "only", "holdMs", "repeat", "content", "info", "attach", "show", "details", "buffsAttach", "order", "look", "place", "scale", "parts", "fx"],
  trigger: ["source", "when", "buffId", "secs", "pct", "hyst", "value"], only: ["source", "op", "value", "field"],
  parts: ["icon", "key", "text", "bar"], icon: ["on", "size", "border", "opacity", "at", "ox", "oy"], key: ["on", "size", "match", "style", "color", "at", "ox", "oy"],
  text: ["on", "str", "font", "size", "color", "weight", "edge", "edgeColor", "at", "ox", "oy"], bar: ["on", "stat", "style", "w", "h", "showPercent", "showValues", "backdrop", "look"],
  fx: ["glow", "outline", "opacity", "anim"], info: ["rows", "labels"], attach: ["buffs"], repeat: ["everyMs", "sound", "volume"],
  area: ["x", "y", "w", "h", "mode", "lock"], watch: ["areas", "iconPx"],
};
const extra = (o, keys, where, errors) => { if (isObj(o)) for (const k of Object.keys(o)) if (!keys.includes(k)) errors.push(`${where}: unknown key "${k}"`); };
const oneOf = (v, list, where, errors) => { if (v !== undefined && !list.includes(v)) errors.push(`${where}: must be one of ${list.join(", ")}`); };

/** A look must use only the known keys and values (normalizeLook clamps; here a changed value is an error). */
function checkLook(l, where, errors) {
  if (l === undefined) return;
  if (!isObj(l)) { errors.push(`${where}: must be an object`); return; }
  extra(l, LOOK_KEYS, where, errors);
  const n = normalizeLook(l);
  const same = (v, got) => (typeof got === "number" ? typeof v === "number" && Math.abs(v - got) <= 0.005 + 1e-9 : upgradeLookValue("", v) === got);
  for (const k of LOOK_KEYS) if (l[k] !== undefined && !same(upgradeLookValue(k, l[k]), n[k])) errors.push(`${where}.${k}: invalid value`);
}

/** Strict check of a posted v4 document. Numbers are clamped by normalizeV4; this refuses what clamping would hide. */
export function validateV4(raw) {
  const errors = [];
  if (!isObj(raw)) return { ok: false, errors: ["document must be an object"] };
  extra(raw, KEYS.doc, "doc", errors);
  if (raw.v !== 4) errors.push("v must be 4");
  for (const k of ["elements", "groups"]) if (raw[k] !== undefined && !Array.isArray(raw[k])) errors.push(`${k} must be a list`);
  if (isObj(raw.watch)) { extra(raw.watch, KEYS.watch, "watch", errors); if (isObj(raw.watch.areas)) for (const [n, a] of Object.entries(raw.watch.areas)) { if (!AREA_NAMES.includes(n)) errors.push(`watch.areas: unknown area "${n}"`); extra(a, KEYS.area, `watch.areas.${n}`, errors); oneOf(a?.mode, AREA_MODES, `watch.areas.${n}.mode`, errors); } }
  const groups = Array.isArray(raw.groups) ? raw.groups : [], gids = new Set(["alerts", "vitals"]);
  if (groups.length > V4_MAX_GROUPS) errors.push(`at most ${V4_MAX_GROUPS} groups`);
  groups.slice(0, V4_MAX_GROUPS).forEach((g, n) => { const w = `groups[${n}]`; if (!isObj(g)) { errors.push(`${w}: must be an object`); return; } extra(g, KEYS.group, w, errors); extra(g.place, KEYS.place, `${w}.place`, errors); oneOf(g.mode, GROUP_MODES, `${w}.mode`, errors); oneOf(g.place?.anchor, ANCHORS, `${w}.place.anchor`, errors); if (typeof g.id !== "string" || !ID_RE.test(g.id)) errors.push(`${w}: id must match ${ID_RE}`); else gids.add(g.id); });
  const els = Array.isArray(raw.elements) ? raw.elements : [], ids = new Set();
  if (els.length > V4_MAX_ELEMENTS) errors.push(`at most ${V4_MAX_ELEMENTS} elements`);
  els.slice(0, V4_MAX_ELEMENTS).forEach((a, n) => {
    const w = `elements[${n}]`;
    if (!isObj(a)) { errors.push(`${w}: must be an object`); return; }
    extra(a, KEYS.element, w, errors); extra(a.place, KEYS.place, `${w}.place`, errors); extra(a.trigger, KEYS.trigger, `${w}.trigger`, errors); extra(a.info, KEYS.info, `${w}.info`, errors); extra(a.attach, KEYS.attach, `${w}.attach`, errors); extra(a.repeat, KEYS.repeat, `${w}.repeat`, errors);
    if (typeof a.id !== "string" || !ID_RE.test(a.id)) errors.push(`${w}: id must match ${ID_RE}`); else if (ids.has(a.id)) errors.push(`${w}: duplicate id "${a.id}"`); else ids.add(a.id);
    if (!ELEMENT_KINDS.includes(a.kind)) errors.push(`${w}: kind must be alert or panel`);
    if (a.group !== undefined && !gids.has(a.group)) errors.push(`${w}: unknown group "${a.group}"`);
    oneOf(a.place?.anchor, ANCHORS, `${w}.place.anchor`, errors); oneOf(a.content, CONTENTS, `${w}.content`, errors); oneOf(a.attach?.buffs, ATTACH_BUFFS, `${w}.attach.buffs`, errors);
    checkLook(a.look, `${w}.look`, errors); checkLook(a.parts?.bar?.look, `${w}.parts.bar.look`, errors);
    if (a.show !== undefined) { if (!isObj(a.show)) errors.push(`${w}.show: must be an object`); else { extra(a.show, SHOW_KEYS, `${w}.show`, errors); for (const k of SHOW_KEYS) if (a.show[k] !== undefined && typeof a.show[k] !== "boolean") errors.push(`${w}.show.${k}: must be true or false`); } }
    if (Array.isArray(a.details)) a.details.forEach((r) => oneOf(r, DETAIL_ROWS, `${w}.details`, errors)); else if (a.details !== undefined) errors.push(`${w}.details: must be a list`);
    oneOf(a.buffsAttach, BUFFS_ATTACH, `${w}.buffsAttach`, errors); oneOf(a.order, PANEL_ORDER, `${w}.order`, errors);
    if (a.kind === "alert") for (const k of ["show", "details", "buffsAttach", "order"]) if (a[k] !== undefined) errors.push(`${w}: an alert has no ${k}`);
    if (a.kind === "panel" && a.trigger !== undefined) errors.push(`${w}: a panel has no trigger`);
    if (a.kind === "alert" && a.content !== undefined) errors.push(`${w}: an alert has no content`);
    if (Array.isArray(a.only)) { if (a.only.length > V4_MAX_ONLY) errors.push(`${w}: at most ${V4_MAX_ONLY} "only" rows`); a.only.forEach((c, k) => extra(c, KEYS.only, `${w}.only[${k}]`, errors)); }
    if (isObj(a.info) && Array.isArray(a.info.rows)) a.info.rows.forEach((r) => oneOf(r, INFO_ROWS, `${w}.info.rows`, errors));
    if (isObj(a.parts)) {
      extra(a.parts, KEYS.parts, `${w}.parts`, errors);
      for (const p of KEYS.parts) { if (a.parts[p] !== undefined) { extra(a.parts[p], KEYS[p], `${w}.parts.${p}`, errors); oneOf(a.parts[p]?.at, ANCHORS, `${w}.parts.${p}.at`, errors); } }
      if (typeof a.parts.text?.str === "string" && a.parts.text.str.length > V3_MAX_TEXT) errors.push(`${w}.parts.text: str over ${V3_MAX_TEXT} chars`);
      const t = a.parts.text?.size; if (t !== undefined && (typeof t !== "number" || t < TEXT_SIZE_MIN || t > TEXT_SIZE_MAX)) errors.push(`${w}.parts.text.size: ${TEXT_SIZE_MIN} to ${TEXT_SIZE_MAX} (% of screen height)`);
      for (const [p, k] of [["text", "color"], ["text", "edgeColor"], ["key", "color"]]) { const c = a.parts[p]?.[k]; if (c !== undefined && !COLOR_RE.test(c)) errors.push(`${w}.parts.${p}: ${k} must be #rrggbb`); }
    }
    if (isObj(a.fx)) { extra(a.fx, KEYS.fx, `${w}.fx`, errors); for (const [g, c] of [["glow", a.fx.glow], ["outline", a.fx.outline]]) if (c?.color !== undefined && !COLOR_RE.test(c.color)) errors.push(`${w}.fx.${g}: color must be #rrggbb`); const an = a.fx.anim; if (isObj(an)) { oneOf(an.start?.kind, ANIM_START, `${w}.fx.anim.start.kind`, errors); oneOf(an.main?.kind, ANIM_MAIN, `${w}.fx.anim.main.kind`, errors); oneOf(an.finish?.kind, ANIM_FINISH, `${w}.fx.anim.finish.kind`, errors); } }
  });
  return { ok: errors.length === 0, errors: errors.slice(0, 20) };
}
