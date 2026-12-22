// v3 -> v4 migration (kept forever) and v4 -> v3 writer for old clients (docs/OVERLAY-UX.md section 12). Pure; vectors: overlay-v4-migration-vectors.json.
//   migrateV3toV4(v3) -> v4     toV3(v4) -> v3 (GET /api/overlay?v=3; chain toV2(toV3(v4)) for ?v=2)
import { normalizeV3, ANCHORS } from "./overlay-v3.mjs";
import { normalizeV4, normalizeFx, AREA_DEFAULTS, V4_LEGACY_MAX, SHOW_KEYS } from "./overlay-v4.mjs";

const AT_X = [-50, 0, 50], AT_Y = [-50, 0, 50];
const bucket = (n) => (n < -25 ? 0 : n > 25 ? 2 : 1);
/** Offset from the icon centre (% of icon size) -> the nearest of the 9 points on the icon, plus the rest as ox/oy. */
export function offsetToAt(cx, cy) {
  const c = bucket(cx), r = bucket(cy);
  return { at: ANCHORS[r * 3 + c], ox: Math.round((cx - AT_X[c]) * 100) / 100, oy: Math.round((cy - AT_Y[r]) * 100) / 100 };
}
/** The inverse: at + ox/oy -> offset from the icon centre. */
export function atToOffset(at, ox = 0, oy = 0) { const i = Math.max(0, ANCHORS.indexOf(at)); return { cx: AT_X[i % 3] + ox, cy: AT_Y[Math.floor(i / 3)] + oy }; }

const numOr = (v, def) => (typeof v === "number" && Number.isFinite(v) ? v : def);
const TOKEN_ROWS = { perhour: "perhour", eta: "ttl", map: "map" };
const STAT_ROWS = { perhour: "perhour", eta: "ttl", gained: "gained", remaining: "left" };
const ROW_STATS = { gained: "gained", left: "remaining" };

function partsFromV3(a) {
  const parts = {}, d = a.display.filter((p) => p.on !== false), e = a.effects;
  const icon = d.find((p) => p.type === "icon"), key = d.find((p) => p.type === "key"), text = d.find((p) => p.type === "text"), bar = d.find((p) => p.type === "bar" && ["hp", "mp", "exp"].includes(p.stat));
  if (icon) parts.icon = { on: true, size: numOr(icon.h, numOr(icon.w, 4)), at: "middle-center" };
  if (key) parts.key = { on: true, size: numOr(key.w, 45), match: false, ...offsetToAt(key.across + key.dx, key.down + key.dy) };
  if (text) parts.text = { on: true, str: text.text ?? "", font: e.font === "maple" ? "maple-game" : e.font, size: e.size, color: e.color, weight: e.weight, edge: ["outline", "double"].includes(e.effect) ? "outline" : ["shadow", "3d"].includes(e.effect) ? "shadow" : "none", edgeColor: e.effectColor, ...offsetToAt(text.across + text.dx, text.down + text.dy) };
  if (bar) parts.bar = { on: true, stat: bar.stat, style: bar.style ?? "game", w: bar.w, h: bar.h };
  return parts;
}
function fxFromV3(e) {
  const glow = e.effect === "glow" || e.effect === "neon";
  return normalizeFx({ glow: { on: glow, color: e.effectColor, strength: Math.min(100, 30 + e.effectW * 10) }, opacity: e.opacity, anim: { main: { kind: e.anim, speed: e.speed, intensity: 50 } } });
}
const sameFlag = (list) => list.length > 1 && list.every((a) => a.layout.anchor === list[0].layout.anchor && a.layout.dx === list[0].layout.dx && a.layout.dy === list[0].layout.dy);

export function migrateV3toV4(raw) {
  const v3 = normalizeV3(raw), legacy = { ...(v3.legacy ?? {}) }, elements = [], panels = [];
  for (const a of v3.auras) {
    const base = { id: a.id, name: a.name, on: a.on, place: { anchor: a.layout.anchor, dx: a.layout.dx, dy: a.layout.dy }, scale: a.layout.scale, parts: partsFromV3(a), fx: fxFromV3(a.effects) };
    if (["buff", "hp", "mp", "exp"].includes(a.kind)) {
      const el = { ...base, kind: "alert", group: "alerts", trigger: { ...a.trigger }, only: a.conditions.slice(0, 2).map((c) => ({ ...c })), holdMs: a.holdMs, repeat: { everyMs: a.repeat?.everyMs ?? 0, sound: a.repeat?.sound ?? false } };
      if (a.conditions.length > 2) (legacy.droppedConditions ??= {})[a.id] = a.conditions.slice(2);
      delete el.trigger.ref; elements.push(el); continue;
    }
    const stats = a.display.filter((p) => p.on !== false && p.type === "bar").map((p) => p.stat), tokens = a.display.filter((p) => p.type === "text").flatMap((p) => [...String(p.text ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
    const rows = [...new Set([...stats.map((s) => STAT_ROWS[s]), ...tokens.map((t) => TOKEN_ROWS[t]), a.kind === "map" ? "map" : null, a.kind === "session" ? "session" : null].filter(Boolean))];
    const bars = [...new Set(stats.filter((s) => ["hp", "mp", "exp"].includes(s)))];
    const content = a.kind === "buff-row" ? "buffs" : bars.length > 1 ? "bars" : bars.length === 1 ? `${bars[0]}-bar` : "info";
    const el = { ...base, kind: "panel", group: "vitals", content, info: { rows: content === "buffs" ? [] : rows, labels: true }, attach: { buffs: "off" } };
    if (a.kind === "map" || a.kind === "session") el.parts = { ...el.parts, text: /** @type {any} */ ({ ...(el.parts.text ?? {}), on: true, str: el.parts.text?.str ?? "", font: a.effects.font, size: a.effects.size, color: a.effects.color, weight: a.effects.weight, at: "bottom-center" }) };
    panels.push(el); elements.push(el);
  }
  const merged = sameFlag(v3.auras.filter((a) => elements.find((e) => e.id === a.id)?.kind === "panel")), p0 = panels[0];
  const groups = [{ id: "alerts", name: "Alerts", mode: "individual", place: { anchor: "top-right", dx: 0, dy: 0 } },
    { id: "vitals", name: "Vitals", mode: merged ? "merged" : "individual", place: p0 ? { ...p0.place } : { anchor: "bottom-center", dx: 0, dy: 0 }, flow: "column", gap: 1 }];
  if (v3.watch.anchor !== "top-right") legacy.watchAnchor = v3.watch.anchor;
  const areas = { ...Object.fromEntries(Object.entries(AREA_DEFAULTS).map(([n, a]) => [n, { ...a, mode: "auto", lock: false }])), buff: { ...v3.watch.area, mode: "pinned", lock: false } };
  const doc = normalizeV4({ v: 4, rev: v3.rev, updated_at: v3.updated_at, parseFps: v3.parseFps, screen: v3.screen, watch: { areas, iconPx: v3.watch.iconPx }, groups, elements, design: v3.design, parts: v3.parts, legacy });
  if (JSON.stringify(doc.legacy ?? {}).length > V4_LEGACY_MAX) delete doc.legacy;
  return doc;
}

/**
 * Several panels in one document become ONE configurable panel: the parts (hp, mp, exp, details, map, buffs) are OR-ed, details are joined in first-seen order,
 * the first panel keeps its look, place, group, order and missing part styles are taken from the later ones. Alerts are not touched. Idempotent.
 */
export function mergePanels(doc) {
  const d = normalizeV4(doc), at = d.elements.map((e, i) => (e.kind === "panel" ? i : -1)).filter((i) => i >= 0);
  if (at.length < 2) return d;
  const ps = at.map((i) => d.elements[i]), m = { ...ps[0], parts: { ...ps[0].parts }, show: {}, details: [] };
  for (const k of SHOW_KEYS) m.show[k] = ps.some((p) => p.show[k]);
  for (const p of ps) { for (const r of p.details) if (!m.details.includes(r)) m.details.push(r); for (const [k, v] of Object.entries(p.parts)) if (!m.parts[k]) m.parts[k] = v; }
  m.on = ps.some((p) => p.on); m.buffsAttach = (ps.find((p) => p.show.buffs) ?? ps[0]).buffsAttach;
  if (m.show.details && !m.details.length) m.details = ["perhour"];
  const elements = d.elements.filter((e, i) => i === at[0] || !at.includes(i)).map((e, i) => (i === at[0] ? m : e));
  return normalizeV4({ ...d, elements });
}

const ROW_TOKENS = { perhour: "{perhour}", ttl: "{eta}", map: "{map}" };
export function toV3(raw) {
  const d = normalizeV4(raw), grp = Object.fromEntries(d.groups.map((g) => [g.id, g])), auras = [];
  for (const e of d.elements) {
    const g = grp[e.group] ?? d.groups[0], p = e.parts, display = [], at = (x) => atToOffset(x.at, x.ox, x.oy);
    const place = g.mode === "merged" ? g.place : e.place;
    let kind = e.kind === "alert" ? e.trigger.source : e.content === "buffs" ? "buff-row" : e.info.rows.length === 1 && e.info.rows[0] === "map" && !p.bar ? "map" : e.info.rows.length === 1 && e.info.rows[0] === "session" && !p.bar ? "session" : "readout";
    if (p.icon) display.push({ type: "icon", w: p.icon.size, across: 0, down: 0 });
    if (p.key) { const o = at(p.key); display.push({ type: "key", w: typeof p.key.size === "number" ? p.key.size : "auto", across: o.cx, down: o.cy }); }
    if (p.text) { const o = at(p.text), tok = e.kind === "panel" ? e.info.rows.map((r) => ROW_TOKENS[r]).filter(Boolean).join(" ") : ""; display.push({ type: "text", text: p.text.str || tok, across: o.cx, down: o.cy }); }
    else if (e.kind === "panel") { const tok = e.info.rows.map((r) => ROW_TOKENS[r]).filter(Boolean).join(" "); if (tok) display.push({ type: "text", text: tok }); }
    if (e.kind === "panel") {
      const stats = e.content === "bars" ? ["hp", "mp", "exp"] : e.content.endsWith("-bar") ? [e.content.slice(0, -4)] : [];
      for (const s of stats) display.push({ type: "bar", stat: s, style: p.bar?.style ?? "game", w: p.bar?.w ?? "auto", h: p.bar?.h ?? "auto" });
      for (const r of e.info.rows) if (ROW_STATS[r]) display.push({ type: "bar", stat: ROW_STATS[r], style: "plain" });
    }
    const t = p.text, an = e.fx.anim.main;
    auras.push({
      id: e.id, name: e.name, on: e.on, kind, trigger: e.kind === "alert" ? { ...e.trigger } : {}, conditions: e.kind === "alert" ? e.only.map((c) => ({ ...c })) : [], holdMs: e.holdMs ?? 0,
      display: display.slice(0, 6), layout: { anchor: place.anchor, dx: place.dx, dy: place.dy, scale: e.scale, flow: g.flow, gap: g.gap, rows: g.rows },
      effects: { font: t?.font === "maple-game" ? "maple" : t?.font ?? "system", weight: t?.weight ?? 700, size: t?.size ?? 4, color: t?.color ?? "#ffffff", opacity: e.fx.opacity, effect: e.fx.glow.on ? "glow" : t?.edge ?? "outline", effectColor: t?.edgeColor ?? "#000000", effectW: e.fx.outline.width, anim: an.kind === "none" ? "none" : an.kind, speed: an.speed },
      ...(e.kind === "alert" ? { repeat: { everyMs: e.repeat.everyMs, sound: e.repeat.sound } } : {}),
    });
  }
  for (const e of d.elements) if (e.kind === "panel" && e.show.buffs && e.content !== "buffs" && auras.length < 64) auras.push({ id: `${e.id.slice(0, 26)}-buffs`, name: `${e.name} buffs`, on: e.on, kind: "buff-row", trigger: {}, display: [{ type: "icon", w: e.parts.icon?.size ?? 4 }], layout: { anchor: e.place.anchor, dx: e.place.dx, dy: e.place.dy, scale: e.scale } });
  const b = d.watch.areas.buff;
  return normalizeV3({ v: 3, rev: d.rev, updated_at: d.updated_at, parseFps: d.parseFps, screen: d.screen, watch: { area: { x: b.x, y: b.y, w: b.w, h: b.h }, anchor: d.legacy?.watchAnchor ?? "top-right", iconPx: d.watch.iconPx }, defaults: { effects: auras[0]?.effects }, auras: auras.slice(0, 64), design: d.design, parts: d.parts, legacy: d.legacy });
}
