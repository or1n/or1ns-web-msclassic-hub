// Aura trigger evaluation (docs/OVERLAY-SPEC.md section 7). Pure: the same rules run in the page preview and (ported) in MWatch;
// both test suites read overlay-trigger-vectors.json.
//   evaluate(aura, readings, now, prev?) -> { active, since, state }   `state` is what to pass back as `prev` next time.
// readings = { buffs: { [id]: { active: bool, remainingSecs?: number } }, hp: { pct }, mp: { pct }, exp: { pct?, perHour?, level? },
//              map: "name", session: "running" | "paused" | "stopped" }. A missing reading (null/undefined) keeps the previous state.
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const normMap = (s) => String(s ?? "").toLowerCase().replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
const cmp = (a, op, b) => (op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : op === ">=" ? a >= b : op === "==" ? a === b : false);

/** Buff entries that apply: one id, or every buff for "any". */
function buffsFor(readings, id) {
  const all = readings?.buffs && typeof readings.buffs === "object" ? readings.buffs : null;
  if (!all) return null;
  if (id === "any" || id === undefined) return Object.values(all);
  return all[String(id)] ? [all[String(id)]] : [];
}

/** One condition (stateless): true, false, or null when the reading is missing. */
export function checkCondition(c, readings) {
  const src = c?.source;
  if (src === "hp" || src === "mp" || src === "exp") {
    const r = readings?.[src], F = { perHour: r?.perHour, ttlSecs: r?.ttlSecs, left: r?.left }, v = num(src === "exp" && c.field in F ? F[c.field] : r?.pct), t = num(c.value);
    return v === null || t === null ? null : cmp(v, c.op, t);
  }
  if (src === "buff") {
    const list = buffsFor(readings, c.value); if (list === null) return null;
    const on = list.some((b) => b?.active);
    return c.op === "missing" ? !on : on;
  }
  if (src === "map") {
    if (typeof readings?.map !== "string" || !readings.map) return null;
    const a = normMap(readings.map), b = normMap(c.value);
    return c.op === "contains" ? a.includes(b) : a === b;
  }
  if (src === "session") return typeof readings?.session === "string" ? readings.session === c.value : null;
  return null;
}

/** The trigger itself, without conditions and hold: true, false, or null (unknown). */
function rawTrigger(aura, kind, readings, now, prev) {
  const t = aura.trigger ?? {}, when = t.when, st = prev ?? {};
  switch (kind) {
    case "buff": case "buff-row": {
      const list = buffsFor(readings, t.buffId); if (list === null) return { v: null };
      const on = list.some((b) => b?.active), rem = list.filter((b) => b?.active).map((b) => num(b.remainingSecs)).filter((x) => x !== null);
      if (when === "active") return { v: on };
      if (when === "always") return { v: true };
      if (when === "ends") {
        const secs = num(t.secs) ?? 0;
        if (secs > 0 && on && rem.length && Math.min(...rem) <= secs) return { v: true, seen: true };
        return { v: !on && !!st.seen, seen: on || (st.seen && !on) };
      }
      if (when === "missing-for") {
        if (on) return { v: false, missingSince: null, seen: true };
        const since = st.missingSince ?? now;
        return { v: now - since >= (num(t.secs) ?? 0) * 1000, missingSince: since };
      }
      return { v: null };
    }
    case "hp": case "mp": {
      const p = num(readings?.[kind]?.pct), th = num(t.pct) ?? 30, h = num(t.hyst) ?? 2;
      if (p === null) return { v: null };
      if (when === "below") return { v: st.active ? p < th + h : p < th };
      if (when === "above") return { v: st.active ? p > th - h : p > th };
      if (when === "changes") return { v: st.last !== undefined && st.last !== p, last: p };
      return { v: null };
    }
    case "exp": {
      const e = readings?.exp;
      if (when === "level-up") { const lv = num(e?.level); if (lv === null) return { v: null }; return { v: st.level !== undefined && lv > st.level, level: lv }; }
      if (when === "perHour-below") { const p = num(e?.perHour); return p === null ? { v: null } : { v: p < (num(t.value) ?? 0) }; }
      if (when === "ttl-below") { const p = num(e?.ttlSecs); return p === null ? { v: null } : { v: p < (num(t.value) ?? 0) }; }
      if (when === "left-below") { const p = num(e?.left); return p === null ? { v: null } : { v: p < (num(t.value) ?? 0) }; }
      return { v: null };
    }
    case "readout": return { v: true };
    case "map": {
      if (when === "always") return { v: true };
      if (typeof readings?.map !== "string" || !readings.map) return { v: null };
      const a = normMap(readings.map);
      if (when === "is") return { v: a === normMap(t.name) };
      if (when === "contains") return { v: a.includes(normMap(t.name)) };
      if (when === "changes") return { v: st.map !== undefined && st.map !== a, map: a };
      return { v: null };
    }
    case "session": {
      if (when === "always") return { v: true };
      return typeof readings?.session === "string" ? { v: readings.session === when } : { v: null };
    }
    default: return { v: null };
  }
}

/** v4 element ({ kind: alert|panel, trigger.source }) or a v3 aura ({ kind: buff|hp|... }): the trigger kind, or "panel" (always shown). */
export function elementKind(a) { return a?.kind === "alert" ? a.trigger?.source ?? "buff" : a?.kind === "panel" ? "panel" : a?.kind; }

export function evaluate(aura, readings, now, prev = null) {
  const st = prev && typeof prev === "object" ? prev : {};
  if (!aura || aura.on === false) return { active: false, since: null, state: {} };
  const kind = elementKind(aura), r = kind === "panel" ? { v: true } : rawTrigger(aura, kind, readings, now, st), conds = aura.only ?? aura.conditions ?? [];
  const { v, ...extra } = r;
  let on = v;
  if (on === true) for (const c of conds) { const ok = checkCondition(c, readings); if (ok === false) { on = false; break; } if (ok === null) { on = null; break; } }
  if (on === null) return { active: !!st.active, since: st.since ?? null, state: { ...st } };
  let lastTrue = st.lastTrue ?? null;
  if (on) lastTrue = now;
  const hold = num(aura.holdMs) ?? 0, active = on || (hold > 0 && lastTrue !== null && now - lastTrue < hold);
  const since = active ? (st.active ? st.since ?? now : now) : null;
  const state = { ...st, ...extra, active, since, lastTrue };
  return { active, since, state };
}
