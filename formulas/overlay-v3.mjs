// Overlay document v3 (docs/OVERLAY-SPEC.md section 2): auras with trigger, display parts, layout and effects. Pure, no I/O.
//   normalizeV3(raw)            -> a complete, clamped v3 document (unknown keys dropped)
//   validateV3(raw)             -> { ok, errors[] } strict check for posts: unknown keys, too many auras/parts, bad ids/colours/anchors
//   migrateV2toV3(v2)           -> v3 (design -> defaults.effects + one "Buff alert" aura, legacy kept)
//   effects.size = text size in PERCENT OF SCREEN HEIGHT (0.5 to 30; px = size / 100 * screen px); icon size (part w) is the same unit
//   toV2(v3)                    -> { v:2, ... } for old MWatch (GET ?v=2)
export const V3_MAX_AURAS = 64, V3_MAX_PARTS = 6, V3_MAX_CONDITIONS = 4, V3_MAX_TEXT = 120, V3_MAX_BYTES = 256 * 1024, LEGACY_MAX = 8 * 1024;
export const ANCHORS = ["top-left", "top-center", "top-right", "middle-left", "middle-center", "middle-right", "bottom-left", "bottom-center", "bottom-right"];
export const KINDS = ["buff", "hp", "mp", "exp", "readout", "map", "session", "buff-row"];
export const PART_TYPES = ["icon", "key", "text", "bar"];
export const FONTS = ["system", "sans", "serif", "mono", "maple", "pixel", "impact", "rounded"];
export const EFFECTS = ["none", "outline", "double", "glow", "neon", "shadow", "3d"];
export const ANIMS = ["none", "pulse", "blink", "bob", "shake", "slide"];
export const BAR_STYLES = ["game", "maple", "plain"];
export const FLOWS = ["row", "column", "grid"];
export const WHEN = {
  buff: ["ends", "active", "missing-for"], hp: ["below", "above", "changes"], mp: ["below", "above", "changes"],
  exp: ["level-up", "perHour-below"], readout: ["always"], map: ["always", "is", "contains", "changes"], session: ["running", "paused", "always"], "buff-row": ["always"],
};
export const COND_SOURCES = ["hp", "mp", "exp", "buff", "map", "session"];
export const COND_OPS = ["<", "<=", ">", ">=", "==", "is", "contains", "active", "missing"];
export const READOUT_STATS = ["hp", "mp", "exp", "perhour", "eta", "gained", "remaining"];
const ID_RE = /^[a-z0-9-]{1,32}$/, COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FPS_DEFAULT = 0; // 0 = automatic; manual 10 to 30 (same as overlay-config clampFps)

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v, min, max, def) => { const n = Number(v); return v === null || v === "" || v === undefined || !Number.isFinite(n) ? def : Math.min(max, Math.max(min, n)); };
const int = (v, min, max, def) => Math.round(num(v, min, max, def));
const pick = (v, list, def) => (list.includes(v) ? v : def);
const str = (v, max, def = "") => (typeof v === "string" ? v.slice(0, max) : def);
const color = (v, def) => (typeof v === "string" && COLOR_RE.test(v) ? v.toLowerCase() : def);
const bool = (v, def) => (typeof v === "boolean" ? v : def);
const size = (v) => (v === "auto" || v === undefined || v === null ? "auto" : num(v, 0, 100, "auto"));

/** Text size: ALWAYS a percent of the screen height, 0.5 to 30 (px = size / 100 * screen height in px). A value above 30 is an earlier pixel guess at a 1080 high screen: divided by 10.8 once, then clamped. */
export const TEXT_SIZE_MIN = 0.5, TEXT_SIZE_MAX = 30, TEXT_SIZE_DEFAULT = 4;
export function textSize(v) {
  const n = Number(v); if (v === null || v === "" || v === undefined || !Number.isFinite(n)) return TEXT_SIZE_DEFAULT;
  return Math.round(Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, n > TEXT_SIZE_MAX ? n / 10.8 : n)) * 100) / 100;
}
export function normalizeEffects(e) {
  const i = isObj(e) ? e : {};
  return {
    font: pick(i.font, FONTS, "system"), weight: int(i.weight, 100, 900, 700), italic: bool(i.italic, false), size: textSize(i.size),
    color: color(i.color, "#ffffff"), opacity: num(i.opacity, 0, 1, 1), effect: pick(i.effect, EFFECTS, "outline"), effectColor: color(i.effectColor, "#000000"),
    effectW: num(i.effectW, 0, 20, 2), anim: pick(i.anim, ANIMS, "none"), speed: num(i.speed, 0.1, 10, 1),
  };
}

function normalizePart(p) {
  const i = isObj(p) ? p : {}, type = pick(i.type, PART_TYPES, "text");
  const out = {
    type, on: bool(i.on, true), anchorTo: pick(i.anchorTo, ["icon", "aura"], type === "icon" ? "aura" : "icon"),
    across: num(i.across, -500, 500, 0), down: num(i.down, -500, 500, 0), dx: num(i.dx, -100, 100, 0), dy: num(i.dy, -100, 100, 0), w: size(i.w), h: size(i.h),
  };
  if (type === "text") out.text = str(i.text, V3_MAX_TEXT, "{buff} {key}");
  if (type === "bar") { out.stat = pick(i.stat, READOUT_STATS, "hp"); out.style = pick(i.style, BAR_STYLES, "game"); }
  if (type === "icon") out.src = pick(i.src, ["buff", "fixed"], "buff");
  return out;
}

function normalizeTrigger(t, kind) {
  const i = isObj(t) ? t : {}, when = pick(i.when, WHEN[kind] ?? ["always"], (WHEN[kind] ?? ["always"])[0]);
  const out = { source: kind === "buff-row" ? "buff" : kind, when };
  if (kind === "buff") { out.buffId = i.buffId === "any" || i.buffId === undefined ? "any" : int(i.buffId, 0, 99999999, "any"); out.secs = num(i.secs, 0, 3600, 0); }
  if (kind === "hp" || kind === "mp") { out.pct = num(i.pct, 0, 100, 30); out.hyst = num(i.hyst, 0, 50, 2); if (i.ref === "hpmp") out.ref = "hpmp"; }
  if (kind === "exp") out.value = num(i.value, 0, 1e12, 0);
  if (kind === "map") out.name = str(i.name, 80);
  return out;
}

function normalizeCondition(c) {
  const i = isObj(c) ? c : {}, source = pick(i.source, COND_SOURCES, "hp");
  const out = { source, op: pick(i.op, COND_OPS, source === "map" || source === "session" ? "is" : "<") };
  out.value = typeof i.value === "string" ? str(i.value, 80) : num(i.value, -1e12, 1e12, 0);
  if (source === "buff") { out.op = pick(i.op, ["active", "missing"], "active"); out.value = typeof i.value === "string" ? str(i.value, 32) : int(i.value, 0, 99999999, 0); }
  return out;
}

export function normalizeAura(a, index = 0) {
  const i = isObj(a) ? a : {}, kind = pick(i.kind, KINDS, "buff"), l = isObj(i.layout) ? i.layout : {}, rep = isObj(i.repeat) ? i.repeat : null;
  const parts = (Array.isArray(i.display) ? i.display : []).slice(0, V3_MAX_PARTS).map(normalizePart);
  const out = {
    id: typeof i.id === "string" && ID_RE.test(i.id) ? i.id : `aura-${index + 1}`, name: str(i.name, 40, "Aura"), on: bool(i.on, true), kind,
    trigger: normalizeTrigger(i.trigger, kind),
    conditions: (Array.isArray(i.conditions) ? i.conditions : []).slice(0, V3_MAX_CONDITIONS).map(normalizeCondition),
    holdMs: int(i.holdMs, 0, 600000, 0),
    display: parts,
    layout: {
      anchor: pick(l.anchor, ANCHORS, "top-right"), dx: num(l.dx, -100, 100, 0), dy: num(l.dy, -100, 100, 0), w: size(l.w), h: size(l.h), scale: num(l.scale, 0.1, 10, 1),
      flow: pick(l.flow, FLOWS, "row"), gap: num(l.gap, 0, 50, 1), rows: int(l.rows, 1, 12, 1),
    },
    effects: normalizeEffects(i.effects),
  };
  if (rep) out.repeat = { everyMs: int(rep.everyMs, 0, 600000, 0), sound: bool(rep.sound, false) };
  return out;
}

const KEYS = {
  doc: ["v", "rev", "updated_at", "parseFps", "screen", "watch", "defaults", "auras", "design", "parts", "legacy"],
  aura: ["id", "name", "on", "kind", "trigger", "conditions", "holdMs", "display", "layout", "effects", "repeat"],
  layout: ["anchor", "dx", "dy", "w", "h", "scale", "flow", "gap", "rows"],
  trigger: ["source", "when", "buffId", "secs", "pct", "hyst", "ref", "value", "name"],
  cond: ["source", "op", "value"],
  part: ["type", "on", "anchorTo", "across", "down", "dx", "dy", "w", "h", "text", "stat", "style", "src"],
  effects: ["font", "weight", "italic", "size",   /* size: % of screen height, 0.5 to 30 */ "color", "opacity", "effect", "effectColor", "effectW", "anim", "speed"],
};
const extra = (o, keys, where, errors) => { if (isObj(o)) for (const k of Object.keys(o)) if (!keys.includes(k)) errors.push(`${where}: unknown key "${k}"`); };

/** Strict check of a posted v3 document. Numbers are clamped by normalizeV3; this refuses what clamping would hide. */
export function validateV3(raw) {
  const errors = [];
  if (!isObj(raw)) return { ok: false, errors: ["document must be an object"] };
  extra(raw, KEYS.doc, "doc", errors);
  if (raw.v !== 3) errors.push("v must be 3");
  if (raw.auras !== undefined && !Array.isArray(raw.auras)) errors.push("auras must be a list");
  const auras = Array.isArray(raw.auras) ? raw.auras : [], ids = new Set();
  if (auras.length > V3_MAX_AURAS) errors.push(`at most ${V3_MAX_AURAS} auras`);
  auras.slice(0, V3_MAX_AURAS).forEach((a, n) => {
    const w = `auras[${n}]`;
    if (!isObj(a)) { errors.push(`${w}: must be an object`); return; }
    extra(a, KEYS.aura, w, errors); extra(a.layout, KEYS.layout, `${w}.layout`, errors); extra(a.trigger, KEYS.trigger, `${w}.trigger`, errors); extra(a.effects, KEYS.effects, `${w}.effects`, errors);
    if (typeof a.id !== "string" || !ID_RE.test(a.id)) errors.push(`${w}: id must match ${ID_RE}`); else if (ids.has(a.id)) errors.push(`${w}: duplicate id "${a.id}"`); else ids.add(a.id);
    if (!KINDS.includes(a.kind)) errors.push(`${w}: kind must be one of ${KINDS.join(", ")}`);
    if (isObj(a.layout) && a.layout.anchor !== undefined && !ANCHORS.includes(a.layout.anchor)) errors.push(`${w}.layout: anchor must be one of the 9 names`);
    if (Array.isArray(a.display)) { if (a.display.length > V3_MAX_PARTS) errors.push(`${w}: at most ${V3_MAX_PARTS} parts`); a.display.forEach((p, k) => { extra(p, KEYS.part, `${w}.display[${k}]`, errors); if (isObj(p) && p.style !== undefined && !BAR_STYLES.includes(p.style)) errors.push(`${w}.display[${k}]: style must be one of ${BAR_STYLES.join(", ")}`); if (isObj(p) && typeof p.text === "string" && p.text.length > V3_MAX_TEXT) errors.push(`${w}.display[${k}]: text over ${V3_MAX_TEXT} chars`); }); }
    if (Array.isArray(a.conditions)) { if (a.conditions.length > V3_MAX_CONDITIONS) errors.push(`${w}: at most ${V3_MAX_CONDITIONS} conditions`); a.conditions.forEach((c, k) => extra(c, KEYS.cond, `${w}.conditions[${k}]`, errors)); }
    if (isObj(a.effects)) for (const k of ["color", "effectColor"]) if (a.effects[k] !== undefined && !COLOR_RE.test(a.effects[k])) errors.push(`${w}.effects: ${k} must be #rrggbb`);
  });
  if (isObj(raw.defaults)) extra(raw.defaults, ["effects"], "defaults", errors);
  return { ok: errors.length === 0, errors: errors.slice(0, 20) };
}

const area = (a) => { const i = isObj(a) ? a : {}; return { x: num(i.x, 0, 100, 0), y: num(i.y, 0, 100, 0), w: num(i.w, 0, 100, 100), h: num(i.h, 0, 100, 100) }; };

export function normalizeV3(raw) {
  const i = isObj(raw) ? raw : {}, ref = isObj(i.screen?.ref) ? i.screen.ref : {}, w = isObj(i.watch) ? i.watch : {};
  const seen = new Set();
  const auras = (Array.isArray(i.auras) ? i.auras : []).slice(0, V3_MAX_AURAS).map((a, n) => {
    const x = normalizeAura(a, n);
    if (seen.has(x.id)) { let k = n + 1; while (seen.has(`aura-${k}`)) k++; x.id = `aura-${k}`; }
    seen.add(x.id); return x;
  });
  const out = {
    v: 3, rev: int(i.rev, 0, 1e9, 0), updated_at: typeof i.updated_at === "string" ? i.updated_at : null,
    parseFps: (() => { const n = Number(i.parseFps); return i.parseFps === null || i.parseFps === "" || i.parseFps === undefined || !Number.isFinite(n) || n < 10 ? FPS_DEFAULT : Math.min(30, Math.round(n)); })(),
    screen: { ref: { w: int(ref.w, 320, 7680, 1920), h: int(ref.h, 240, 4320, 1080) } },
    watch: { area: area(w.area), anchor: pick(w.anchor, ANCHORS, "top-right"), iconPx: int(w.iconPx, 8, 128, 32) },
    defaults: { effects: normalizeEffects(i.defaults?.effects) },
    auras,
    design: isObj(i.design) ? i.design : null,
    parts: { buffs: { on: bool(i.parts?.buffs?.on, true) } },
  };
  const legacy = isObj(i.legacy) ? i.legacy : {};
  if (Object.keys(legacy).length && JSON.stringify(legacy).length < LEGACY_MAX) out.legacy = legacy;
  return out;
}

/** A v2 file ({ design, parts, parseFps, legacy? }) becomes v3: design = default look + one "Buff alert" aura. */
export function migrateV2toV3(v2) {
  const i = isObj(v2) ? v2 : {}, d = isObj(i.design) ? i.design : null, arr = isObj(d?.arr) ? d.arr : {};
  const eff = d ? { font: d.font, weight: d.weight, italic: d.italic, size: d.size, color: d.color, opacity: d.opacity, effect: d.effect, effectColor: d.effectColor, effectW: d.effectW, anim: d.anim, speed: d.speed } : {};
  const gx = Number(d?.x), gy = Number(d?.y), hasPos = Number.isFinite(gx) && Number.isFinite(gy);
  const col = !hasPos ? 2 : gx < 33.3 ? 0 : gx > 66.6 ? 2 : 1, row = !hasPos ? 0 : gy < 33.3 ? 0 : gy > 66.6 ? 2 : 1;
  const anchor = ANCHORS[row * 3 + col], ax = [0, 50, 100][col], ay = [0, 50, 100][row];
  const display = [{ type: "icon" }];
  if (arr.key !== false) display.push({ type: "key", across: num(arr.keyAcross, -500, 500, 0), down: num(arr.keyDown, -500, 500, 110) });
  if (arr.text !== false) display.push({ type: "text", text: typeof d?.text === "string" && d.text ? d.text : "{buff}", across: num(arr.textAcross, -500, 500, 0), down: num(arr.textDown, -500, 500, 150) });
  const aura = { id: "buff-alert", name: "Buff alert", kind: "buff", trigger: { when: "ends", buffId: "any" }, display, layout: { anchor, dx: hasPos ? num(gx - ax, -100, 100, 0) : 0, dy: hasPos ? num(gy - ay, -100, 100, 0) : 0 }, effects: eff };
  return normalizeV3({ ...i, v: 3, defaults: { effects: eff }, auras: [aura], legacy: i.legacy });
}

/** The old shape for MWatch builds that only know v2. */
export function toV2(v3) {
  const d = normalizeV3(v3), out = { v: 2, updated_at: d.updated_at, design: d.design, parts: d.parts, parseFps: d.parseFps };
  if (d.legacy) out.legacy = d.legacy;
  return out;
}
